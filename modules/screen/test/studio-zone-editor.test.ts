// @vitest-environment happy-dom
/**
 * The zone editor as the browser runs it (static/studio-zone.js and studio-layout.js, #540), on
 * the page the server draws (src/studio/zone-views.ts), with studio.js's real helpers and strings:
 * a drag that moved nothing, the region map once a box lists nothing, the photo wall's seconds, a
 * zone whose layout is gone, a handle drag the browser cancels, and a hidden hero box.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Element, HTMLButtonElement, HTMLElement, HTMLInputElement, Window } from "happy-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BUILT_IN_LAYOUTS } from "../src/compose/layouts.js";
import { CLIENT_KEYS, translator } from "../src/studio/messages.js";
import type { ViewContext } from "../src/studio/views.js";
import { zoneEditorView, type Zone } from "../src/studio/zone-views.js";

// The environment's globals, typed by happy-dom: this module's compiler has no DOM library.
const win = globalThis as unknown as Window;
const { document } = win;
const t = translator("en");
const STUDIO_JS = readFileSync(join(import.meta.dirname, "../static/studio.js"), "utf8");
// A plain script has no types, so the path stays a value rather than a module to look up.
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
  hub_qr: "always",
  screen_name: "auto",
  hero_region: null,
  grow_for_showcase: false,
  motion_level: null,
  ticker_speed: null,
  smoothness: "smooth",
  sound: { enabled: false, device_id: null },
  revision: 3,
  ...extra,
});

interface Call {
  method: string;
  url: string;
  body: Record<string, unknown>;
}

/** The zone page with its scripts run, as a browser loads it. */
async function open(z: Zone, edit: string | null = null) {
  const text = JSON.stringify(Object.fromEntries(CLIENT_KEYS.map((k) => [k, t(k)])));
  document.body.innerHTML = `<script type="application/json" id="canccu-studio-text">${text}</script>
    <p class="canccu-studio-notice" role="status" hidden></p>
    ${String(zoneEditorView(c, z, BUILT_IN_LAYOUTS, [], [z], z.layout_id, edit)).replace(/<iframe[^>]*><\/iframe>/g, "")}`;
  win.eval(STUDIO_JS);
  const calls: Call[] = [];
  // studio-zone.js takes the helpers as it starts, so they are replaced before it runs.
  Object.assign((win as unknown as { canccuStudio: object }).canccuStudio, {
    api: (method: string, url: string, body: Record<string, unknown>) => {
      // The running previews' notice reads them as the page opens (studio-screen-preview.js).
      if (method === "GET")
        return Promise.resolve({ ok: true, status: 200, data: { previews: [] } });
      calls.push({ method, url, body });
      // The preview frame is cut from this page, so a preview's answer must not reach it.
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
    calls,
    notice: document.querySelector(".canccu-studio-notice") as HTMLElement,
    region: (id: string) => form.querySelector(`[data-region="${id}"]`) as HTMLElement,
    changes: () =>
      [...form.querySelectorAll("[data-changes] li")].map((li) => li.textContent.trim()),
    submit: async () => {
      form.dispatchEvent(new win.Event("submit", { bubbles: true, cancelable: true }));
      await new Promise((resolve) => setTimeout(resolve, 0));
    },
  };
}

afterEach(() => {
  document.body.innerHTML = "";
  win.sessionStorage.clear();
});
// happy-dom's DragEvent drops the `dataTransfer` and `clientY` passed to it, so the event carries
// its own; the rows measure 0 high, so the pointer is below the middle of the row it is over.
function drag(target: Element, type: string): void {
  const event = new win.DragEvent(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, "dataTransfer", { value: { effectAllowed: "none" } });
  Object.defineProperty(event, "clientY", { value: 1 });
  target.dispatchEvent(event);
}
const layoutWidgets = (region: HTMLElement) =>
  (region.querySelector("[name=layout_widgets]") as HTMLInputElement).checked;
// A tap on a pool box's Own list card: its list, turns and timing show in that way only (#923).
const ownList = (r: Element) => {
  (r.querySelector("[data-mode=own]+label") as HTMLElement).click();
};

describe("a drag of a widget row", () => {
  it("that moved nothing keeps the box on the layout's widgets", async () => {
    const { region, form } = await open(zone());
    const row = region("venue_rail").querySelector("[data-widgets] li") as HTMLElement;
    drag(row, "dragstart");
    drag(row, "dragend");
    expect(layoutWidgets(region("venue_rail"))).toBe(true);
    expect((form.querySelector("[data-save]") as HTMLInputElement).disabled).toBe(true);
  });

  it("that changed the order makes the widgets the box's own", async () => {
    const { region, changes } = await open(zone());
    const [first, second] = [...region("venue_rail").querySelectorAll("[data-widgets] li")];
    drag(first as HTMLElement, "dragstart");
    drag(second as HTMLElement, "dragover");
    drag(first as HTMLElement, "dragend");
    expect(layoutWidgets(region("venue_rail"))).toBe(false);
    expect(changes()).toContain(t("change.order", { region: "Venue card" }));
  });
});
describe("the region map", () => {
  it("says Nothing once the last widget of a box is removed", async () => {
    const { form, region } = await open(zone());
    const shows = () =>
      form.querySelector('[data-pick="venue_rail"] [data-shows]')?.textContent.trim() ?? "";
    expect(shows()).not.toBe(t("zone.region_empty"));
    for (const remove of region("venue_rail").querySelectorAll<HTMLElement>(
      '[data-widget-move="remove"]',
    ))
      remove.click();
    expect(shows()).toBe(t("zone.region_empty"));
  });
});

describe("the ticker's pace and the smoothness (#922)", () => {
  const pick = (form: HTMLElement, name: string, value: string) => {
    const field = form.querySelector(`[name=${name}]`) as unknown as HTMLInputElement;
    field.value = value;
    field.dispatchEvent(new win.Event("change", { bubbles: true }));
  };

  it("shows the zone's own, the event's pace and `smooth` by default", async () => {
    const { form } = await open(zone({ ticker_speed: "fast" }));
    // The option drawn selected: happy-dom misreads `value` of a select whose first option is "".
    const value = (name: string) =>
      form.querySelector(`[name=${name}] option[selected]`)?.getAttribute("value");
    expect(value("ticker_speed")).toBe("fast");
    expect(value("smoothness")).toBe("smooth");
    const options = [...form.querySelectorAll("[name=ticker_speed] option")].map((o) =>
      o.getAttribute("value"),
    );
    expect(options).toEqual(["", "slow", "normal", "fast"]);
  });

  it("lists a change in Changes, previews it and saves it", async () => {
    const { form, calls, submit, changes } = await open(zone());
    pick(form, "ticker_speed", "slow");
    pick(form, "smoothness", "very_smooth");
    expect(changes().join(" ")).toContain(t("zone.ticker_speed"));
    expect(changes().join(" ")).toContain(t("zone.smoothness"));
    (form.querySelector("[data-zone-preview]") as HTMLElement).click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(calls[0]?.url).toMatch(/\/preview$/);
    expect(calls[0]?.body).toMatchObject({ ticker_speed: "slow", smoothness: "very_smooth" });
    await submit();
    expect(calls.at(-1)?.body).toMatchObject({ ticker_speed: "slow", smoothness: "very_smooth" });
    pick(form, "ticker_speed", "");
    await submit();
    expect(calls.at(-1)?.body).toMatchObject({ ticker_speed: null });
  });
});
describe("the photo wall's seconds", () => {
  const seconds = (region: HTMLElement, value: string) => {
    const input = region.querySelector("[name=photo_seconds]") as HTMLInputElement;
    input.value = value;
    input.dispatchEvent(new win.Event("input", { bubbles: true }));
  };

  for (const bad of ["7.5", "4", "61"]) {
    it(`refuses ${bad}: nothing is saved or previewed, and the notice says why`, async () => {
      const { region, calls, submit, notice, form } = await open(zone());
      ownList(region("hero"));
      seconds(region("hero"), bad);
      await submit();
      (form.querySelector("[data-zone-preview]") as HTMLElement).click();
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(calls).toEqual([]);
      expect(notice.textContent).toBe(t("photo_wall.seconds_invalid"));
    });
  }

  it("saves a whole number from 5 to 60 on the box's photo entry", async () => {
    const { region, calls, submit } = await open(zone());
    ownList(region("hero"));
    seconds(region("hero"), "12");
    await submit();
    expect(calls).toHaveLength(1);
    const regions = calls[0]?.body.regions as Record<
      string,
      { widgets: Record<string, unknown>[] }
    >;
    expect(regions.hero?.widgets.find((w) => w.widget === "photo")).toEqual({
      widget: "photo",
      props: { photo_seconds: 12 },
    });
  });
});

describe("a zone whose layout is gone", () => {
  const stale = zone({
    layout_id: "gone",
    regions: {
      hero: { area: { column: 1, row: 2, columns: 6, rows: 10 } },
      rail: { hidden: true },
    },
  });

  it("draws the Pulse's boxes, not the old layout's sizes and hidden boxes, and says so", async () => {
    const { form } = await open(stale);
    const box = (id: string) =>
      form.querySelector(`[data-boxes] [data-pick="${id}"]`) as HTMLElement;
    expect(box("hero").style.gridArea).toBe("2 / 1 / span 10 / span 8");
    expect(box("rail").hidden).toBe(false);
    expect(form.querySelectorAll("[data-fill-gap]")).toHaveLength(0);
    expect(document.body.textContent).toContain(t("zone.layout_missing", { layout: "gone" }));
  });

  it("saves without them", async () => {
    const { form, calls, submit } = await open(stale);
    const name = form.querySelector("[name=name]") as HTMLInputElement;
    name.value = "Main hall";
    name.dispatchEvent(new win.Event("input", { bubbles: true }));
    await submit();
    expect(calls[0]?.body.regions).toEqual({});
  });

  it("previews the Pulse it draws, here and on a screen, and keeps the saved id", async () => {
    const { form, calls, submit } = await open(stale);
    (form.querySelector("[data-zone-preview]") as HTMLElement).click();
    await vi.waitFor(() => {
      expect(calls).toHaveLength(1);
    });
    const dialog = document.querySelector("[data-screen-preview-dialog]") as HTMLElement;
    dialog.insertAdjacentHTML(
      "afterbegin",
      '<input type="radio" name="preview_device" value="d1" checked>',
    );
    const start = dialog.querySelector("[data-screen-preview-start]") as HTMLButtonElement;
    start.disabled = false;
    start.click();
    await vi.waitFor(() => {
      expect(calls).toHaveLength(2);
    });
    expect(calls[0]?.url).toBe("/api/screen/zones/main/preview");
    expect(calls[0]?.body.layout_id).toBe("pulse");
    expect(calls[1]?.url).toBe("/api/screen/devices/d1/preview");
    expect((calls[1]?.body.zone as Zone).layout_id).toBe("pulse");
    await submit();
    expect(calls[2]?.body.layout_id).toBe("gone");
  });
});

describe("a handle drag", () => {
  for (const end of ["pointercancel", "lostpointercapture"]) {
    it(`stops at ${end}: a later pointer move resizes nothing`, async () => {
      const { form } = await open(zone());
      const map = form.querySelector("[data-boxes]") as HTMLElement;
      map.getBoundingClientRect = () => new win.DOMRect(0, 0, 120, 120);
      const hero = map.querySelector('[data-pick="hero"]') as HTMLElement;
      const handle = hero.querySelector('[data-edge="right"]') as HTMLElement;
      handle.setPointerCapture = () => undefined;
      const pointer = (type: string, clientX: number) =>
        handle.dispatchEvent(new win.PointerEvent(type, { bubbles: true, clientX, pointerId: 1 }));
      pointer("pointerdown", 80);
      pointer("pointermove", 70);
      expect(hero.style.gridArea).toBe("2 / 1 / span 10 / span 7");
      pointer(end, 70);
      pointer("pointermove", 50);
      expect(hero.style.gridArea).toBe("2 / 1 / span 10 / span 7");
    });
  }
});

describe("hiding the box that holds the hero role", () => {
  it("gives the role back to Hero, on the card, in Changes and in what is saved", async () => {
    const { form, region, changes, calls, submit } = await open(
      zone({ layout_id: "dashboard", hero_region: "online" }),
    );
    const hide = region("online").querySelector("[data-box-hide]") as HTMLInputElement;
    hide.checked = true;
    hide.dispatchEvent(new win.Event("change", { bubbles: true }));
    const pressed = (id: string) =>
      form.querySelector(`[data-hero="${id}"]`)?.getAttribute("aria-pressed");
    expect(pressed("hero")).toBe("true");
    expect(pressed("online")).toBe("false");
    expect(changes()).toContain(t("change.hero", { from: "Online", to: "Hero" }));
    await submit();
    expect(calls[0]?.body.hero_region).toBeNull();
  });
});

// #787 D3, D4, sheet 06: the organiser switches an item off and back, and picks the hero's turn.
describe("the hero's rotation in Studio", () => {
  const switchOf = (row: Element) => row.querySelector("[data-widget-on]") as HTMLInputElement;
  const toggle = (input: HTMLInputElement) => {
    input.checked = !input.checked;
    input.dispatchEvent(new win.Event("change", { bubbles: true }));
  };

  it("switches an item off in its place, says so in Changes, and saves `enabled: false`", async () => {
    const { region, changes, submit, calls } = await open(zone());
    ownList(region("hero"));
    const rows = [...region("hero").querySelectorAll("[data-widgets] li")];
    expect(rows.every((r) => switchOf(r).checked)).toBe(true);
    toggle(switchOf(rows[2] as Element));
    expect(changes()).toContain(
      t("change.switched_off", { region: "Hero", widget: "Food status" }),
    );
    expect(changes().some((l) => l.includes(t("change.removed", { region: "Hero", widget: "Food status" })))).toBe(false); // prettier-ignore
    await submit();
    const saved = (calls.at(-1)?.body.regions as Record<string, { widgets: unknown[] }>).hero;
    expect(saved?.widgets[2]).toEqual({ widget: "food_status", enabled: false });
    expect(saved?.widgets.map((w) => (w as { widget: string }).widget)).toEqual([
      "countdown", "agenda_timeline", "food_status", "leaderboard", "now_playing", "photo",
      "playlist", "stats",
    ]); // prettier-ignore
  });

  it("switches it back on, which drops the setting", async () => {
    const z = zone({
      regions: { hero: { widgets: [{ widget: "stats", enabled: false }, { widget: "clock" }] } },
    });
    const { region, submit, calls } = await open(z);
    const row = region("hero").querySelector("[data-widgets] li") as Element;
    expect(switchOf(row).checked).toBe(false);
    expect(row.classList.contains("canccu-studio-widget--off")).toBe(true);
    toggle(switchOf(row));
    await submit();
    const saved = (calls.at(-1)?.body.regions as Record<string, { widgets: unknown[] }>).hero;
    expect(saved?.widgets).toEqual([{ widget: "stats" }, { widget: "clock" }]);
  });

  it("counts only the items switched on in the box's summary on the map, as drawn and as switched", async () => {
    const z = zone({
      regions: { hero: { widgets: [{ widget: "stats", enabled: false }, { widget: "clock" }] } },
    });
    const { form, region } = await open(z);
    const shows = () =>
      form.querySelector('[data-pick="hero"] [data-shows]')?.textContent.trim() ?? "";
    expect(shows()).toBe(t("mode.own_short", { count: 1 }));
    const [stats, clock] = [...region("hero").querySelectorAll("[data-widgets] li")];
    toggle(switchOf(stats as Element));
    expect(shows()).toBe(t("mode.own_short", { count: 2 }));
    toggle(switchOf(clock as Element));
    expect(shows()).toBe(t("mode.own_short", { count: 1 }));
  });

  it("offers 30, 45 and 60 s as chips for the hero, the layout's 45 s pressed", async () => {
    const { region, submit, calls } = await open(zone());
    const chips = [...region("hero").querySelectorAll("[data-dwell-chip]")] as HTMLButtonElement[];
    expect(chips.map((c) => c.textContent.trim())).toEqual(["30 s", "45 s", "60 s"]);
    expect(chips.map((c) => c.getAttribute("aria-pressed"))).toEqual(["false", "true", "false"]);
    expect(region("rail").querySelector("[data-dwell-chip]")).toBeNull();
    (chips[2] as HTMLButtonElement).click();
    expect(chips.map((c) => c.getAttribute("aria-pressed"))).toEqual(["false", "false", "true"]);
    await submit();
    const saved = (calls.at(-1)?.body.regions as Record<string, Record<string, unknown>>).hero;
    expect(saved?.dwell_seconds).toBe(60);
  });
});

describe("a chip in a box (#919)", () => {
  const meta = (row: Element) =>
    row.querySelector(".canccu-studio-widget__meta")?.textContent.trim() ?? "";

  it("says it is drawn in the box, not its seconds, as drawn and once added", async () => {
    const z = zone({ regions: { rail: { widgets: [{ widget: "agenda_now" }, { widget: "next_chip" }] } } }); // prettier-ignore
    const { region } = await open(z);
    const rows = () => [...region("rail").querySelectorAll("[data-widgets] li")];
    expect(rows().map(meta)).toEqual(["40 s", t("zone.widget_chip")]);
    (rows()[1]?.querySelector('[data-widget-move="remove"]') as HTMLElement).click();
    const add = region("rail").querySelector("[name=add]") as HTMLInputElement;
    add.value = "next_chip";
    (region("rail").querySelector("[data-widget-add]") as HTMLElement).click();
    expect(rows().map(meta)).toEqual(["40 s", t("zone.widget_chip")]);
  });
});

describe("a tab on another layout (#923)", () => {
  const other = () => zone({ regions_by_layout: { dashboard: { hero: { dwell_seconds: 20 } } } });

  it("previews that layout with the tab's boxes, here and on a screen", async () => {
    const { form, calls } = await open(other(), "dashboard");
    (form.querySelector("[data-zone-preview]") as HTMLElement).click();
    await vi.waitFor(() => {
      expect(calls).toHaveLength(1);
    });
    expect(calls[0]?.body.layout_id).toBe("dashboard");
    expect(calls[0]?.body.regions).toEqual({ hero: { dwell_seconds: 20 } });
  });

  it("asks before leaving the tab with changes not saved, and not without", async () => {
    const { form } = await open(other(), "dashboard");
    const tab = document.querySelector("[data-edit-tab=pulse]") as HTMLElement;
    const confirm = vi.fn(() => false);
    (win as unknown as { confirm: unknown }).confirm = confirm;
    const click = () => {
      const e = new win.MouseEvent("click", { bubbles: true, cancelable: true });
      tab.dispatchEvent(e);
      return e.defaultPrevented;
    };
    expect(click()).toBe(false);
    expect(confirm).not.toHaveBeenCalled();
    const dwell = form.querySelector(
      '[data-region="hero"] [name=dwell_seconds]',
    ) as HTMLInputElement;
    dwell.value = "33";
    dwell.dispatchEvent(new win.Event("input", { bubbles: true }));
    expect(click()).toBe(true);
    expect(confirm).toHaveBeenCalledOnce();
    confirm.mockReturnValue(true);
    expect(click()).toBe(false);
  });
});
