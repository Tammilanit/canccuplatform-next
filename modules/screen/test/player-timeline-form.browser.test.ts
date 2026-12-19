/// <reference lib="dom" />
/**
 * The coming hours never cut a name (#981; player/src/timeline-fit.ts, timeline.css), in Chromium,
 * where the widths are real: a box whose line would cut a label, or leave an item out, shows the
 * day schedule (time · name · place) instead; a box with room keeps the line, every label whole.
 */
import { readFile } from "node:fs/promises";
import { afterAll, describe, expect, it } from "vitest";
import { timelineFields } from "../src/compose/timeline.js";
import { aroundNow } from "./stack/day.mjs";
import { unitsOf } from "./stack/coming-hours.mjs";
import type { Page } from "playwright-core";
import { bundle, draw, launch, screenPage, tick } from "./player-browser.js";

interface Area {
  column: number;
  row: number;
  columns: number;
  rows: number;
}

const STATES = JSON.parse(
  await readFile(new URL("fixtures/pulse-states.json", import.meta.url), "utf8"),
) as {
  landscape: {
    time: string;
    tenant: { time_zone: string };
    regions: { id: string; area: Area; order: number[]; rotation: string; widgets: unknown[] }[];
  };
};

const browser = await launch();
const code = browser === undefined ? undefined : await bundle();
afterAll(async () => {
  await browser?.close();
});

/** Some of the run of show's names, short enough for any line. */
const SHORT = new Map([
  ["Dinner", "Food"],
  ["Demo Game Cup, semis", "Semis"],
  ["Board games corner", "Games"],
  ["Pub quiz", "Quiz"],
  ["Demo Game Cup, grand final", "Final"],
]);

/** What the box shows: its form, and each item as drawn, cut or whole. */
interface Drawn {
  form: string;
  items: number;
  /** The line's labels: each name, and whether a clamp, an ellipsis or the box cut it. */
  labels: { name: string; cut: boolean }[];
  /** A stair's rows (frame 10b), one line each: the name, and whether the box or an ellipsis cut it. */
  stair: { name: string; cut: boolean; outside: boolean; wide: boolean; overAxis: boolean }[];
  /** The schedule's rows as shown: time, name and place, and whether any is cut. */
  rows: { text: string; cut: boolean }[];
  /** The stair's rows folded before the box grew to `grow`, else 0. */
  folded: number;
}

/**
 * A web font that arrives after the first fit (a theme's own face), set three times its size so
 * the line's labels no longer fit: the form is fitted again once it is in.
 */
async function lateFont(page: Page): Promise<void> {
  const bytes = await readFile(
    new URL("../../../events/demo/themes/level-up/fonts/chakra-petch-700.woff2", import.meta.url),
  );
  await page.evaluate(async (b64) => {
    const data = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    // `sizeAdjust` is Chromium's descriptor (CSS size-adjust), not yet in the DOM types.
    const face = new FontFace("t-late", data, { sizeAdjust: "300%" } as FontFaceDescriptors);
    await face.load();
    document.fonts.add(face);
  }, bytes.toString("base64"));
  await tick(page, 1000);
}

async function drawIn(
  area: Area,
  size: [number, number],
  short = false,
  late = false,
  grow?: { to: Area; names: ReadonlyMap<string, string> },
): Promise<Drawn> {
  if (browser === undefined || code === undefined) throw new Error("no browser");
  const state = structuredClone(STATES.landscape);
  const now = Date.parse(state.time);
  const zone = state.tenant.time_zone;
  const time = (iso: string) =>
    new Intl.DateTimeFormat("en-GB", {
      timeZone: zone,
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).format(Date.parse(iso));
  // Short, the three that share two lanes: a small box shows two (timeline.css).
  const agenda = aroundNow(now)
    .flatMap((i) => {
      if (!short) return [i];
      const title = SHORT.get(i.title);
      return title === undefined || title === "Games" || title === "Final" ? [] : [{ ...i, title }];
    })
    .map((i) => ({ ...i, title: grow?.names.get(i.title) ?? i.title }));
  const view = timelineFields(agenda, {
    nowMs: now,
    timeZone: zone,
    zoneKey: undefined,
    unitsWide: unitsOf(area.columns),
    orders: [],
    time,
  });
  if (view === null) throw new Error("the fixture left the coming hours empty");
  const hero = state.regions.find((r) => r.id === "hero");
  if (hero === undefined) throw new Error("the fixture has no hero");
  hero.area = area;
  hero.rotation = "director";
  hero.order = [0];
  hero.widgets = [
    {
      widget: "agenda_timeline",
      template: null,
      embed: null,
      dwell_seconds: 45,
      stale_after_seconds: null,
      view: { qr: null, stale: false, empty: false, ...view },
    },
  ];
  const css = late
    ? '.lanstage-widget--agenda_timeline .lanstage-widget__span{font-family:"t-late",sans-serif}'
    : "";
  const page = await screenPage(browser, code, size, now, css);
  await draw(page, state);
  if (late) await lateFont(page);
  let folded = 0;
  if (grow !== undefined) {
    folded = await page.$$eval(".lanstage-widget__stair-row--off", (rows) => rows.length);
    hero.area = grow.to;
    await draw(page, state);
    await tick(page, 1000);
  }
  const drawn = await page.evaluate(() => {
    const widget = document.querySelector<HTMLElement>(".lanstage-widget--agenda_timeline");
    if (widget === null) throw new Error("the coming hours were not drawn");
    const shown = (e: Element) =>
      getComputedStyle(e).display !== "none" && e.getClientRects().length > 0;
    // A clamp hides whole lines: more than half a letter's height (timeline-fit.ts).
    const cut = (e: Element) =>
      e.scrollHeight > e.clientHeight + parseFloat(getComputedStyle(e).fontSize) / 2 ||
      e.scrollWidth > e.clientWidth + 1;
    const box = widget.getBoundingClientRect();
    const outside = (e: Element) => {
      const r = e.getBoundingClientRect();
      return r.right > box.right + 1 || r.bottom > box.bottom + 1;
    };
    const labels = [...widget.querySelectorAll(".lanstage-widget__span")]
      .filter(shown)
      .map((s) => ({
        name: s.querySelector(".lanstage-widget__name")?.textContent ?? "",
        cut: [...s.querySelectorAll(".lanstage-widget__name, .lanstage-widget__range")]
          .filter(shown)
          .some((e) => cut(e) || outside(e)),
      }));
    const rows = [...widget.querySelectorAll(".lanstage-widget__slot")]
      .filter(shown)
      .map((row) => ({
        text: [
          ...row.querySelectorAll(
            ".lanstage-widget__starts, .lanstage-widget__name, .lanstage-widget__where",
          ),
        ]
          .filter(shown)
          .map((c) => c.textContent.trim())
          .join(" · "),
        cut: [row, ...row.querySelectorAll("*")].filter(shown).some((e) => cut(e) || outside(e)),
      }));
    // The stair (frame 10b): a row an item in a narrow box, its name one line beside its bar.
    const stair = [...widget.querySelectorAll(".lanstage-widget__stair-label")]
      .filter(shown)
      .map((l) => ({
        name: l.textContent,
        cut: cut(l) || outside(l),
        outside: outside(l),
        // Wider than its whole row: the one name that may end in "…" (#1088).
        wide: l.scrollWidth > (l.parentElement?.clientWidth ?? 0) + 1,
        overAxis: l.getBoundingClientRect().bottom > (widget.querySelector(".lanstage-widget__axis")?.getBoundingClientRect().top ?? Infinity) + 1, // prettier-ignore
      }));
    return {
      form: widget.dataset.form ?? "line",
      items: widget.querySelectorAll(".lanstage-widget__span").length,
      labels,
      stair,
      rows,
    };
  });
  await page.close();
  return { ...drawn, folded };
}

/** The Pulse's rail at 1080p: 640 × 540, as the split's rail and the Dashboard's boxes. */
const RAIL: Area = { column: 9, row: 2, columns: 4, rows: 6 };
/** The Pulse's hero: 1280 × 900. */
const HERO: Area = { column: 1, row: 2, columns: 8, rows: 10 };
/** A Dashboard box of the pool's eight: 640 × 450. */
const DASH_BOX: Area = { column: 9, row: 7, columns: 4, rows: 5 };
/** A box under the smallest the pool gives the line (640 × 360): 640 × 270, a zone's own pick. */
const SMALL: Area = { column: 9, row: 2, columns: 4, rows: 3 };

describe.skipIf(browser === undefined)("the coming hours' form", { timeout: 60_000 }, () => {
  // Brief E (#1088): the rail and a 640 × 450 Dashboard box draw the coming hours' timeline, as
  // frame 10b does; a name wider than the room the server gave it beside its bar takes the row's
  // other side or the row itself, so only a name wider than its whole row ends in "…".
  it.each([
    ["rail", 1920, 1080, RAIL],
    ["rail", 3840, 2160, RAIL],
    ["640 × 450 box", 1920, 1080, DASH_BOX],
  ] as const)("keeps the %s's long names on the stair at %i × %i", async (_, w, h, area) => {
    const d = await drawIn(area, [w, h]);
    expect(d.form).toBe("line");
    expect(d.stair.length).toBeGreaterThanOrEqual(3);
    expect(d.stair.filter((l) => l.outside)).toEqual([]);
    expect(d.stair.filter((l) => l.cut && !l.wide).map((l) => l.name)).toEqual([]);
    // A row the box has no room for folds, never one on the axis.
    expect(d.stair.filter((l) => l.overAxis).map((l) => l.name)).toEqual([]);
  });

  it("shows a box under the line's floor its run of show as a day schedule, every row whole", async () => {
    const d = await drawIn(SMALL, [1920, 1080]);
    expect(d.form).toBe("list");
    expect(d.rows.filter((r) => r.cut)).toEqual([]);
  });

  it("keeps the line where every label fits, none cut", async () => {
    const d = await drawIn(HERO, [1920, 1080]);
    expect(d.form).toBe("line");
    expect(d.labels.length).toBe(d.items);
    expect(d.labels.filter((l) => l.cut)).toEqual([]);
  });

  it("keeps the line in a small box whose names are short, as a stair of one row an item", async () => {
    const d = await drawIn(RAIL, [1920, 1080], true);
    expect(d.form).toBe("line");
    // The lanes are not drawn in a box this narrow: each item has a row of its own (frame 10b).
    expect(d.labels).toEqual([]);
    expect(d.stair.length).toBeGreaterThanOrEqual(3);
    expect(d.stair.filter((l) => l.cut)).toEqual([]);
  });

  it("draws the lanes, not the stair, in a box as wide as the hero", async () => {
    const d = await drawIn(HERO, [1920, 1080]);
    expect(d.stair).toEqual([]);
    expect(d.labels.length).toBeGreaterThan(0);
  });

  it("keeps the first rows of a schedule too long for its box, never a cut one", async () => {
    const d = await drawIn(SMALL, [1920, 1080]);
    expect(d.form).toBe("list");
    expect(d.rows.length).toBeGreaterThan(0);
    expect(d.rows.length).toBeLessThan(d.items);
    expect(d.rows[0]?.text).toContain("Dinner");
    expect(d.rows.filter((r) => r.cut)).toEqual([]);
  });

  // The review of #1088: a row the stair folded at one size came back at the next unplaced, at the
  // server's guess of its side, so its name could end in "…" with room for it on its row.
  it("places the rows it folded again when the box grows", async () => {
    // The fourth row, folded in the 640 × 450 box, named so that the server's side cuts it.
    const names = new Map([["Pub quiz", "Demo Game Cup, bronze"]]);
    const d = await drawIn(DASH_BOX, [1920, 1080], false, false, { to: { ...DASH_BOX, row: 2, rows: 10 }, names }); // prettier-ignore
    expect(d.folded, "a row folded before the box grew").toBeGreaterThan(0);
    expect(d.stair.map((l) => l.name)).toContain("Demo Game Cup, bronze");
    expect(d.form).toBe("line");
    expect(d.stair.filter((l) => l.cut && !l.wide).map((l) => l.name)).toEqual([]);
  });

  it("fits the form again when a late web font no longer fits the line", async () => {
    const d = await drawIn(HERO, [1920, 1080], false, true);
    expect(d.form).toBe("list");
    expect(d.rows.filter((r) => r.cut)).toEqual([]);
  });
});
