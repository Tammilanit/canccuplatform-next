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
import { NO_LIVE, type EditorLive } from "../src/studio/zone-live.js";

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
  show_names: true,
  sound: { enabled: false, device_id: null },
  revision: 3,
  ...extra,
});

async function open(
  z: Zone,
  layoutId: string | null = z.layout_id,
  edit: string | null = null,
  live: EditorLive = NO_LIVE,
) {
  const text = JSON.stringify(Object.fromEntries(CLIENT_KEYS.map((k) => [k, t(k)])));
  const view = zoneEditorView(c, z, BUILT_IN_LAYOUTS, [], [z], layoutId, edit, live);
  document.body.innerHTML = `<script type="application/json" id="lanstage-studio-text">${text}</script>
    <p class="lanstage-studio-notice" role="status" hidden></p>
    ${String(view).replace(/<iframe[^>]*><\/iframe>/g, "")}`;
  win.eval(STUDIO_JS);
  const calls: { method: string; body: Record<string, unknown> }[] = [];
  Object.assign((win as unknown as { lanstageStudio: object }).lanstageStudio, {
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
    changes: () =>
      [...form.querySelectorAll("[data-changes] li")].map((li) => li.textContent.trim()),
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

const pick = (region: HTMLElement, mode: string) => {
  const radio = region.querySelector(`[data-mode="${mode}"]`) as HTMLInputElement;
  radio.checked = true;
  change(radio);
};
const tile = (form: HTMLElement, id: string) =>
  form.querySelector(`[data-pick="${id}"] [data-shows]`)?.textContent.trim();

describe("a box's three ways (sheet 01)", () => {
  it("shows no list, turns or timing for an automatic box, and its way on the map", async () => {
    const { form, region } = await open(zone());
    const own = region("rail").querySelector("[data-own-list]") as HTMLElement;
    expect(own.hidden).toBe(true);
    expect(tile(form, "rail")).toBe(t("mode.auto"));
    pick(region("rail"), "own");
    expect(own.hidden).toBe(false);
    expect(tile(form, "rail")).toBe(t("mode.own_short", { count: 3 }));
  });

  it("saves the layout's list as the box's own, on a list's default turns", async () => {
    const { region, saved, changes } = await open(zone());
    pick(region("rail"), "own");
    expect(changes()).toContain(t("change.mode_own", { region: "Side rail" }));
    const rail = (await saved())?.regions as Record<string, Record<string, unknown>>;
    expect(rail.rail?.widgets).toEqual([
      { widget: "agenda_now" },
      { widget: "countdown" },
      { widget: "milestone" },
    ]);
    expect(rail.rail).not.toHaveProperty("rotation");
  });

  it("pins with the picker in its card, on the map and in Changes", async () => {
    const { form, region, saved, changes } = await open(zone());
    pick(region("rail"), "pin");
    expect(tile(form, "rail")).toBe(t("mode.pinned_short", { widget: t("widget.countdown") }));
    const pin = region("rail").querySelector("[name=pin]") as HTMLSelectElement;
    pin.value = "leaderboard";
    change(pin);
    expect(changes()).toContain(
      t("change.mode_pin", { region: "Side rail", widget: t("widget.leaderboard") }),
    );
    expect((await saved())?.regions).toEqual({ rail: { pin: { widget: "leaderboard" } } });
  });

  it("drops the list and the pin when a box goes back to automatic", async () => {
    const z = zone({
      regions: { rail: { widgets: [{ widget: "agenda_now" }], pin: { widget: "leaderboard" } } },
    });
    const { region, saved } = await open(z);
    expect((region("rail").querySelector('[data-mode="own"]') as HTMLInputElement).checked).toBe(
      true,
    );
    pick(region("rail"), "auto");
    expect((await saved())?.regions).toEqual({});
  });

  it("saves no turns of its own for an automatic box when something else changes", async () => {
    const { form, saved } = await open(zone());
    const photo = form.querySelector('[name=pool_widget][value="photo"]') as HTMLInputElement;
    photo.checked = false;
    change(photo);
    expect((await saved())?.regions).toEqual({});
  });

  it("shows the layout's list, not Automatic, for a box resized too small for the pool", async () => {
    // #1258: as the screens do (content.ts, poolPlan), on the box's own size, not the layout's.
    const tiny = { area: { column: 9, row: 2, columns: 1, rows: 1 } };
    const { form, region } = await open(zone({ regions: { rail: tiny } }));
    expect(tile(form, "rail")).not.toBe(t("mode.auto"));
    expect(region("rail").querySelector("[data-mode]")).toBeNull();
    expect((region("rail").querySelector("[data-own-list]") as HTMLElement).hidden).toBe(false);
  });

  it("lists what fits the box and says what does not, and why", async () => {
    const { region } = await open(zone());
    const fits = region("rail").querySelector("[data-fits]") as HTMLElement;
    const chips = [...fits.querySelectorAll(".lanstage-chip")].map((c) => c.textContent.trim());
    expect(chips).toContain(t("widget.leaderboard"));
    expect(chips).not.toContain(t("widget.playlist"));
    expect(fits.textContent).toContain(
      t("fits.not", { widget: t("widget.playlist"), size: "1080 × 608" }),
    );
  });
});

describe("the layout tabs and the pool's rows", () => {
  const live: EditorLive = {
    shape: null,
    switches: [{ layout: "dashboard", kind: "window", text: "20:00–22:00" }],
    now: {
      agenda_now: { kind: "showing", box: "Hero", layout: "Pulse" },
      leaderboard: { kind: "news", minutes: 2 },
      food_status: { kind: "empty" },
    },
  };

  it("give each tab what draws its layout", async () => {
    const { form } = await open(zone(), "pulse", null, live);
    const sub = (id: string) =>
      form.querySelector(`[data-edit-tab="${id}"] .lanstage-studio-tab__sub`)?.textContent.trim();
    expect(sub("pulse")).toBe(t("editing.own"));
    expect(sub("dashboard")).toBe(t("editing.window", { times: "20:00–22:00" }));
    expect(sub("pulse_portrait")).toBe(t("editing.portrait"));
    expect(sub("split")).toBeUndefined();
  });

  it("say what each widget is doing now, its size and its switch", async () => {
    const z = zone({
      pool: { exclude: ["playlist"] },
      regions_by_layout: { dashboard: { hero: { pin: { widget: "bracket" } } } },
    });
    const { form, changes } = await open(z, "pulse", null, live);
    const row = (type: string) =>
      form.querySelector(`[name=pool_widget][value="${type}"]`)?.closest("li") as HTMLElement;
    const now = (type: string) =>
      row(type).querySelector(".lanstage-studio-pool__now")?.textContent.trim();
    expect(now("agenda_now")).toBe(t("pool.now.showing", { box: "Hero", layout: "Pulse" }));
    expect(now("leaderboard")).toBe(t("pool.now.news", { minutes: 2 }));
    expect(now("food_status")).toBe(t("pool.now.empty", { reason: t("pool.empty.food_status") }));
    expect(now("bracket")).toBe(t("pool.now.pinned", { layout: "Six boxes", box: "Main spot" }));
    expect(now("playlist")).toBe(t("pool.now.off"));
    expect(now("photo")).toBe(t("pool.now.in"));
    expect(row("stats").querySelector(".lanstage-studio-pool__size")?.textContent).toBe(
      t("pool.size.small"),
    );
    expect(row("playlist").querySelector(".lanstage-studio-pool__size")?.textContent).toBe(
      t("pool.size.hero"),
    );
    const photo = row("photo").querySelector("[name=pool_widget]") as HTMLInputElement;
    photo.checked = false;
    change(photo);
    expect(changes()).toEqual([t("change.pool_off", { widget: t("widget.photo") })]);
    expect((form.querySelector("[data-unsaved]") as HTMLElement).hidden).toBe(false);
  });
});
