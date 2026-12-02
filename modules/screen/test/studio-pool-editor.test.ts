// @vitest-environment happy-dom
/**
 * The zone editor's boxes per layout and the zone's pool as the browser runs them (#923 D3, D12;
 * static/studio-pool.js through studio-zone.js, on the page src/studio/zone-views.ts draws): a
 * tab saves into `regions_by_layout`, a picked layout moves the old boxes aside, a pin and a pool
 * switch save as the contract has them.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { HTMLElement, HTMLInputElement, HTMLSelectElement, Window } from "happy-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BUILT_IN_LAYOUTS } from "../src/compose/layouts.js";
import { CLIENT_KEYS, translator } from "../src/studio/messages.js";
import type { ViewContext } from "../src/studio/views.js";
import { zoneEditorView, type Zone } from "../src/studio/zone-views.js";

const win = globalThis as unknown as Window;
const { document } = win;
const t = translator("en");
const STUDIO_JS = readFileSync(join(import.meta.dirname, "../static/studio.js"), "utf8");
const SCRIPT = "../static/studio-zone.js";
const c: ViewContext = {
  t,
  rights: new Set(["screen.zones.write"]),
  nowMs: 0,
  timeZone: "UTC",
  startUrl: null,
};
const zone = (extra: Partial<Zone> = {}): Zone => ({
  key: "main",
  name: "Main",
  layout_id: "pulse",
  regions: {},
  regions_by_layout: {},
  pool: { exclude: [] },
  header: null,
  hub_qr: "rotate",
  screen_name: "auto",
  hero_region: null,
  grow_for_showcase: true,
  motion_level: null,
  ticker_speed: null,
  smoothness: "smooth",
  sound: { enabled: false, device_id: null },
  revision: 3,
  ...extra,
});

async function open(z: Zone, layoutId: string | null = z.layout_id, edit: string | null = null) {
  const text = JSON.stringify(Object.fromEntries(CLIENT_KEYS.map((k) => [k, t(k)])));
  const view = zoneEditorView(c, z, BUILT_IN_LAYOUTS, [], [z], layoutId, edit);
  document.body.innerHTML = `<script type="application/json" id="canccu-studio-text">${text}</script>
    <p class="canccu-studio-notice" role="status" hidden></p>
    ${String(view).replace(/<iframe[^>]*><\/iframe>/g, "")}`;
  win.eval(STUDIO_JS);
  const calls: { method: string; body: Record<string, unknown> }[] = [];
  Object.assign((win as unknown as { canccuStudio: object }).canccuStudio, {
    api: (method: string, url: string, body: Record<string, unknown>) => {
      if (method === "GET")
        return Promise.resolve({ ok: true, status: 200, data: { previews: [] } });
      calls.push({ method, body });
      if (url.endsWith("/preview"))
        return Promise.resolve({ ok: false, status: 400, data: { error: { code: "x" } } });
      return Promise.resolve({ ok: true, status: 200, data: { revision: z.revision + 1 } });
    },
    reloadWith: vi.fn(),
  });
  vi.resetModules();
  await import(/* @vite-ignore */ SCRIPT);
  const form = document.querySelector("form[data-zone]") as HTMLElement;
  return {
    form,
    region: (id: string) => form.querySelector(`[data-region="${id}"]`) as HTMLElement,
    saved: async () => {
      form.dispatchEvent(new win.Event("submit", { bubbles: true, cancelable: true }));
      await new Promise((resolve) => setTimeout(resolve, 0));
      return calls.find((call) => call.method === "PUT")?.body;
    },
  };
}

const change = (el: HTMLElement) => el.dispatchEvent(new win.Event("change", { bubbles: true }));

afterEach(() => {
  document.body.innerHTML = "";
  win.sessionStorage.clear();
});

describe("the layout tabs", () => {
  it("list the zone's own layout first, and mark a layout with its own setup", async () => {
    const { form } = await open(
      zone({ regions_by_layout: { dashboard: { hero: { idle: "blank" } } } }),
    );
    const tabs = [...form.querySelectorAll("[data-edit-tab]")].map((a) =>
      a.getAttribute("data-edit-tab"),
    );
    expect(tabs[0]).toBe("pulse");
    const dash = form.querySelector('[data-edit-tab="dashboard"]') as HTMLElement;
    expect(dash.textContent).toContain("●");
  });

  it("save another layout's boxes in `regions_by_layout`, the zone's own untouched", async () => {
    const own = { rail: { idle: "blank" } };
    const { region, saved } = await open(zone({ regions: own }), "pulse", "dashboard");
    const idle = region("online").querySelector("[name=idle]") as HTMLSelectElement;
    idle.value = "next";
    change(idle);
    const body = await saved();
    expect(body?.regions).toEqual(own);
    expect(body?.regions_by_layout).toEqual({ dashboard: { online: { idle: "next" } } });
    expect(body?.layout_id).toBe("pulse");
  });

  it("move the old layout's boxes aside when the zone picks another layout", async () => {
    const own = { rail: { idle: "blank" } };
    const split = { hero: { idle: "next" } };
    const { saved } = await open(zone({ regions: own, regions_by_layout: { split } }), "split");
    const body = await saved();
    expect(body?.layout_id).toBe("split");
    expect(body?.regions).toEqual(split);
    expect(body?.regions_by_layout).toEqual({ pulse: own });
  });
});

describe("a box's pin and the pool", () => {
  it("saves a pin as one widget entry", async () => {
    const { region, saved } = await open(zone());
    const pin = region("rail").querySelector("[name=pin]") as HTMLSelectElement;
    expect([...pin.options].map((o) => o.value)).toContain("leaderboard");
    expect([...pin.options].map((o) => o.value)).not.toContain("playlist");
    pin.value = "leaderboard";
    change(pin);
    expect((await saved())?.regions).toEqual({ rail: { pin: { widget: "leaderboard" } } });
  });

  it("saves a pool widget switched off in `pool.exclude`", async () => {
    const { form, saved } = await open(zone());
    const photo = form.querySelector('[name=pool_widget][value="photo"]') as HTMLInputElement;
    photo.checked = false;
    change(photo);
    expect((await saved())?.pool).toEqual({ exclude: ["photo"] });
  });

  it("offers no pin on a box that keeps its own list, as the venue rail", async () => {
    const { region } = await open(zone());
    expect(region("venue_rail").querySelector("[name=pin]")).toBeNull();
  });
});
