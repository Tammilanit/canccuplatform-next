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
import { unitsOf } from "./stack/handed.mjs";
import { bundle, draw, launch, screenPage } from "./player-browser.js";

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
  /** The schedule's rows as shown: time, name and place, and whether any is cut. */
  rows: { text: string; cut: boolean }[];
}

async function drawIn(area: Area, size: [number, number], short = false): Promise<Drawn> {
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
  const agenda = aroundNow(now).flatMap((i) => {
    if (!short) return [i];
    const title = SHORT.get(i.title);
    return title === undefined || title === "Games" || title === "Final" ? [] : [{ ...i, title }];
  });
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
  const page = await screenPage(browser, code, size, now, "");
  await draw(page, state);
  const drawn = await page.evaluate(() => {
    const widget = document.querySelector<HTMLElement>(".canccu-widget--agenda_timeline");
    if (widget === null) throw new Error("the coming hours were not drawn");
    const shown = (e: Element) =>
      getComputedStyle(e).display !== "none" && e.getClientRects().length > 0;
    const cut = (e: Element) =>
      e.scrollHeight > e.clientHeight + 1 || e.scrollWidth > e.clientWidth + 1;
    const box = widget.getBoundingClientRect();
    const outside = (e: Element) => {
      const r = e.getBoundingClientRect();
      return r.right > box.right + 1 || r.bottom > box.bottom + 1;
    };
    const labels = [...widget.querySelectorAll(".canccu-widget__span")].filter(shown).map((s) => ({
      name: s.querySelector(".canccu-widget__name")?.textContent ?? "",
      cut: [...s.querySelectorAll(".canccu-widget__name, .canccu-widget__range")]
        .filter(shown)
        .some((e) => cut(e) || outside(e)),
    }));
    const rows = [...widget.querySelectorAll(".canccu-widget__slot")].filter(shown).map((row) => ({
      text: [
        ...row.querySelectorAll(
          ".canccu-widget__starts, .canccu-widget__name, .canccu-widget__where",
        ),
      ]
        .filter(shown)
        .map((c) => c.textContent.trim())
        .join(" · "),
      cut: [row, ...row.querySelectorAll("*")].filter(shown).some((e) => cut(e) || outside(e)),
    }));
    return {
      form: widget.dataset.form ?? "line",
      items: widget.querySelectorAll(".canccu-widget__span").length,
      labels,
      rows,
    };
  });
  await page.close();
  return drawn;
}

/** The Pulse's rail at 1080p: 640 × 540, as the split's rail and the Dashboard's boxes. */
const RAIL: Area = { column: 9, row: 2, columns: 4, rows: 6 };
/** The Pulse's hero: 1280 × 900. */
const HERO: Area = { column: 1, row: 2, columns: 8, rows: 10 };
/** A box under the smallest the pool gives the line (640 × 360): 640 × 270, a zone's own pick. */
const SMALL: Area = { column: 9, row: 2, columns: 4, rows: 3 };

describe.skipIf(browser === undefined)("the coming hours' form", { timeout: 60_000 }, () => {
  it("shows a small box's run of show as a day schedule, every row whole", async () => {
    const d = await drawIn(RAIL, [1920, 1080]);
    expect(d.form).toBe("list");
    expect(d.labels).toEqual([]);
    expect(d.rows.length).toBe(d.items);
    expect(d.rows[0]?.text).toMatch(/^\d\d:\d\d · Dinner · Café$/);
    expect(d.rows.filter((r) => r.cut)).toEqual([]);
  });

  it("shows the day schedule at 4K too, where a box of the same share cut names", async () => {
    const d = await drawIn(RAIL, [3840, 2160]);
    expect(d.form).toBe("list");
    expect(d.rows.filter((r) => r.cut)).toEqual([]);
  });

  it("keeps the line where every label fits, none cut", async () => {
    const d = await drawIn(HERO, [1920, 1080]);
    expect(d.form).toBe("line");
    expect(d.labels.length).toBe(d.items);
    expect(d.labels.filter((l) => l.cut)).toEqual([]);
  });

  it("keeps the line in a small box whose names are short", async () => {
    const d = await drawIn(RAIL, [1920, 1080], true);
    expect(d.form).toBe("line");
    expect(d.labels.length).toBe(d.items);
    expect(d.labels.filter((l) => l.cut)).toEqual([]);
  });

  it("keeps the first rows of a schedule too long for its box, never a cut one", async () => {
    const d = await drawIn(SMALL, [1920, 1080]);
    expect(d.form).toBe("list");
    expect(d.rows.length).toBeGreaterThan(0);
    expect(d.rows.length).toBeLessThan(d.items);
    expect(d.rows[0]?.text).toContain("Dinner");
    expect(d.rows.filter((r) => r.cut)).toEqual([]);
  });
});
