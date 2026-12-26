// @vitest-environment happy-dom
/**
 * The living layout in Studio and on the crew's remote (#1496 D7; src/studio/shape-words.ts, the
 * zone editor with static/studio-zone.js): the shape playing and why in plain words, Living first
 * among the layouts, Let go on a held zone, a box set by hand that asks to hold, and the remote's
 * Hold menu.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { HTMLElement, HTMLSelectElement, Window } from "happy-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BUILT_IN_LAYOUTS } from "../src/compose/layouts.js";
import { CLIENT_KEYS, translator } from "../src/studio/messages.js";
import { remoteHold, shapeWords, withLiving } from "../src/studio/shape-words.js";
import type { ShapeView } from "../src/studio/shape-words.js";
import type { ViewContext } from "../src/studio/views.js";
import { zoneEditorView, zoneSummary, type Zone } from "../src/studio/zone-views.js";
import { NO_LIVE } from "../src/studio/zone-live.js";
import type { EditorLive } from "../src/studio/zone-live.js";

const win = globalThis as unknown as Window;
const { document } = win;
const t = translator("en");
const SCRIPT = "../static/studio-zone.js";
const STUDIO_JS = readFileSync(join(import.meta.dirname, "../static/studio.js"), "utf8");
const c: ViewContext = {
  t,
  rights: new Set(["screen.zones.write"]),
  nowMs: 0,
  timeZone: "Europe/Helsinki",
  startUrl: null,
};
const zone = (extra: Partial<Zone> = {}): Zone => ({
  key: "main",
  name: "Main",
  layout_id: "living",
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
  show_names: true,
  sound: { enabled: false, device_id: null },
  revision: 3,
  ...extra,
});
const shape = (extra: Partial<ShapeView> = {}): ShapeView => ({
  layout_id: "busy",
  living: true,
  why: "one_leads",
  item: "Demo Game Cup",
  next: null,
  ...extra,
});
const name = (id: string) => BUILT_IN_LAYOUTS.find((l) => l.id === id)?.name ?? id;
const live = (s: ShapeView | null): EditorLive => ({ ...NO_LIVE, shape: s });

describe("the shape and why in plain words", () => {
  it("says each why, with the item where one leads, and the change coming", () => {
    const say = (s: Partial<ShapeView>) => shapeWords(c, shape(s), name);
    expect(say({})).toBe("Living: Busy · A lot is live · Demo Game Cup leads");
    expect(say({ item: null })).toBe("Living: Busy · A lot is live, one thing leads");
    expect(say({ layout_id: "pulse", why: "everyday", item: null })).toBe("Living: One big · The everyday shape"); // prettier-ignore
    expect(say({ layout_id: "pulse", why: "stands_out" })).toBe("Living: One big · Demo Game Cup is on"); // prettier-ignore
    expect(say({ layout_id: "pulse", why: "showcase" })).toBe("Living: One big · Big moment: Demo Game Cup"); // prettier-ignore
    expect(say({ layout_id: "dashboard", why: "nothing_leads" })).toBe("Living: Six boxes · A lot is live, nothing leads"); // prettier-ignore
    expect(say({ layout_id: "quiet", why: "quiet_hours" })).toBe("Living: Quiet · Quiet hours");
    expect(say({ layout_id: "quiet", why: "late" })).toBe("Living: Quiet · Late and calm");
    expect(say({ layout_id: "quiet", why: "little_live" })).toBe("Living: Quiet · Little is live");
    expect(say({ living: false, layout_id: "pulse", why: "held" })).toBe("Held on One big by the crew"); // prettier-ignore
    expect(say({ living: false, why: "window" })).toBe("Held on Busy by the schedule");
    expect(say({ living: false, why: "scene" })).toBe("Held on Busy by a scene");
    // 19:42 UTC is 21:42 in the event's time zone.
    expect(say({ why: "changing", next: { layout_id: "dashboard", at: "2026-03-14T19:42:00Z" } })).toBe("Living: Busy · Changing to Six boxes at 21:42"); // prettier-ignore
  });

  it("names the shape in the editor's summary line", () => {
    const layouts = withLiving(c, BUILT_IN_LAYOUTS, shape());
    expect(zoneSummary(c, zone(), layouts, [], live(shape()))).toContain("Living: Busy · A lot is live · Demo Game Cup leads"); // prettier-ignore
  });
});

async function open(z: Zone, s: ShapeView | null) {
  const text = JSON.stringify(Object.fromEntries(CLIENT_KEYS.map((k) => [k, t(k)])));
  const layouts = withLiving(c, BUILT_IN_LAYOUTS, s);
  const view = zoneEditorView(c, z, layouts, [], [z], z.layout_id, null, live(s));
  document.body.innerHTML = `<script type="application/json" id="lanstage-studio-text">${text}</script>
    <p class="lanstage-studio-notice" role="status" hidden></p>
    ${String(view).replace(/<iframe[^>]*><\/iframe>/g, "")}`;
  win.eval(STUDIO_JS);
  const calls: { method: string; body: Record<string, unknown> }[] = [];
  Object.assign((win as unknown as { lanstageStudio: object }).lanstageStudio, {
    api: (method: string, url: string, body: Record<string, unknown>) => {
      if (method === "GET") return Promise.resolve({ ok: true, status: 200, data: { previews: [] } }); // prettier-ignore
      calls.push({ method, body });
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

afterEach(() => {
  document.body.innerHTML = "";
  win.sessionStorage.clear();
  vi.unstubAllGlobals();
});

describe("a living zone in the editor", () => {
  it("offers Living first, picked, on the shape playing now, with no layout gone missing", async () => {
    const { form } = await open(zone(), shape());
    const picks = [...form.querySelectorAll("[data-layout-pick]")];
    expect(picks[0]?.getAttribute("data-layout-pick")).toBe("living");
    expect(picks[0]?.getAttribute("aria-current")).toBe("true");
    expect(picks[0]?.textContent).toContain("Follows the evening");
    expect(form.getAttribute("data-shape")).toBe("busy");
    expect(form.querySelector('[data-region="online"]')).not.toBeNull();
    expect(document.body.innerHTML).not.toContain("This zone&#39;s layout");
    expect(document.body.innerHTML).not.toContain("This zone's layout");
    expect(form.querySelector('[data-url$="/hold"]')).toBeNull();
  });

  it("asks before a box set by hand holds the screen, and saves the hold with the living settings kept", async () => {
    const living = { hero: { dwell_seconds: 30 } };
    // The question is the shell's in-page one (undo.js, #1603), never the browser's confirm.
    const ask = vi.fn<(o: object) => Promise<boolean>>(() => Promise.resolve(false));
    vi.stubGlobal("lanstageUndo", { ask, offer: vi.fn() });
    const first = await open(zone({ regions: living }), shape());
    const pin = first.region("rail").querySelector("[name=pin]") as HTMLSelectElement;
    pin.value = "leaderboard";
    pin.dispatchEvent(new win.Event("change", { bubbles: true }));
    expect(await first.saved()).toBeUndefined();
    expect(ask).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Hold the screen on Busy?", act: "Hold it" }),
    );
    ask.mockReturnValue(Promise.resolve(true));
    const body = await first.saved();
    expect(body).toMatchObject({
      layout_id: "busy",
      regions: { ...living, rail: { pin: { widget: "leaderboard" } } },
      regions_by_layout: { living },
    });
  });

  it("saves shared settings on a living zone without asking", async () => {
    const ask = vi.fn(() => Promise.resolve(true));
    vi.stubGlobal("lanstageUndo", { ask, offer: vi.fn() });
    const { region, saved } = await open(zone(), shape());
    const idle = region("rail").querySelector("[name=idle]") as HTMLSelectElement;
    idle.value = "blank";
    idle.dispatchEvent(new win.Event("change", { bubbles: true }));
    expect(await saved()).toMatchObject({ layout_id: "living", regions: { rail: { idle: "blank" } } }); // prettier-ignore
    expect(ask).not.toHaveBeenCalled();
  });
});

describe("a held zone in the editor", () => {
  it("lets go through the hold", async () => {
    const { form } = await open(zone({ layout_id: "split" }), shape({ living: false, layout_id: "split", why: "held" })); // prettier-ignore
    const letGo = form.querySelector('[data-url="/api/screen/zones/main/hold"]') as HTMLElement;
    expect(letGo.textContent.trim()).toBe("Let go");
    expect(JSON.parse(letGo.getAttribute("data-body") ?? "")).toEqual({ layout_id: null, revision: 3 }); // prettier-ignore
    expect(form.querySelector("[data-layout-pick]")?.getAttribute("data-layout-pick")).toBe("living"); // prettier-ignore
  });
});

describe("the crew's remote", () => {
  const holds = (html: string) =>
    [...html.matchAll(/data-body="([^"]+)"/g)].map((m) => (JSON.parse((m[1] ?? "").replaceAll("&quot;", '"')) as { layout_id: string | null }).layout_id); // prettier-ignore

  it("shows the shape and why, and holds any built-in shape", () => {
    const html = String(remoteHold(c, zone(), shape()));
    expect(html).toContain("Living: Busy · A lot is live · Demo Game Cup leads");
    expect(holds(html)).toEqual(["pulse", "busy", "dashboard", "quiet", "hero", "split", "ambient"]); // prettier-ignore
    expect(html).toContain("Hold on Six boxes");
  });

  it("lets go of a held zone beside the Hold menu, which offers the other layouts", () => {
    const html = String(remoteHold(c, zone({ layout_id: "hero" }), shape({ living: false, layout_id: "hero", why: "held" }))); // prettier-ignore
    const at = html.indexOf('id="lanstage-studio-hold-main"');
    expect(html.slice(0, at)).toMatch(
      /aria-controls="lanstage-studio-hold-main"[^>]*data-hold-menu/,
    );
    expect(holds(html.slice(at))).toEqual(["pulse", "busy", "dashboard", "quiet", "split", "ambient"]); // prettier-ignore
    expect(holds(html.slice(0, at))).toEqual([null]);
    expect(html).toContain("Held on Hero by the crew");
  });

  it("offers no hold without the right to change zones", () => {
    const html = String(remoteHold({ ...c, rights: new Set() }, zone(), shape()));
    expect(html).toContain("Living: Busy");
    expect(holds(html)).toEqual([]);
  });
});
