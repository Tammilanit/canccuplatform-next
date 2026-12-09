/// <reference lib="dom" />
/**
 * Portrait reads from across the room like landscape (#984), in Chromium: its header and ticker,
 * each a band 4/3 the height of landscape's row, draw their type 4/3 larger; a box below the hero
 * draws each widget at least as large as landscape's box does, larger where its box has the
 * room, and never cuts, hides or crowds out what it drew at landscape's size. 4K is the same
 * screen at twice the pixels.
 */
import { readFile } from "node:fs/promises";
import { afterAll, describe, expect, it } from "vitest";
import { buildRegions } from "../src/compose/build.js";
import { foodFields } from "../src/compose/food.js";
import { collectSamples } from "./stack/readability.mjs";
import { ALL_LIVE, liveFacts } from "./pool-facts.js";
import { bundle, draw, fontFace, launch, screenPage, tick } from "./player-browser.js";

interface Entry {
  widget: string;
  view: Record<string, unknown>;
}
interface Region {
  id: string;
  role: string | null;
  area: Record<string, number>;
  order: number[];
  rotation: string;
  widgets: Entry[];
}
interface State {
  time: string;
  regions: Region[];
}

const STATES = JSON.parse(
  await readFile(new URL("fixtures/pulse-states.json", import.meta.url), "utf8"),
) as { landscape: State; portrait: State; dashboard: State };
/** A Dashboard box (640 × 450 at 1080p): the landscape box of about Right now's strip's area. */
STATES.dashboard = JSON.parse(
  await readFile(new URL("fixtures/dashboard-state.json", import.meta.url), "utf8"),
) as State;

/**
 * A theme's fonts: what fits a line depends on the face, and the device's differs between CI and
 * a local Chromium, so the sizes this file compares would too.
 */
const FONTS = Promise.all([
  fontFace("level-up", "exo-2-500.woff2", "t-body"),
  fontFace("level-up", "chakra-petch-700.woff2", "t-display"),
]).then(
  (faces) =>
    faces.join("") +
    ':root{--canccu-font-body:"t-body";--canccu-font-heading:"t-display";--canccu-font-display:"t-display"}',
);

const browser = await launch();
const code = browser === undefined ? undefined : await bundle();
afterAll(async () => {
  await browser?.close();
});

/** Each widget's entry: the fixture's, and the statistics as compose gives them with counts. */
function entries(): Map<string, Entry> {
  const out = new Map<string, Entry>();
  for (const r of STATES.portrait.regions) for (const w of r.widgets) out.set(w.widget, w);
  const { regions } = buildRegions({
    zone: { key: "main", layoutId: "dashboard", regions: {} },
    windowLayoutId: null,
    themeLayouts: [],
    portrait: false,
    facts: liveFacts(ALL_LIVE),
  });
  for (const r of regions)
    for (const w of r.widgets)
      if (["stats", "voice_rooms", "agenda_timeline"].includes(w.widget)) out.set(w.widget, w);
  // The food box in the server's words now (#982: the lead labelled, the count under the
  // pizzeria), which the fixture predates.
  const food = out.get("food_status");
  if (food !== undefined) {
    const at = "2026-11-26T05:00:00.000Z";
    const view = foodFields(
      [
        {
          id: "o1",
          seq: 1,
          state: "open",
          pizzeria_name: "Demo Pizzeria",
          target_at: at,
          closes_at: at,
          estimate_at: null,
          pickup: null,
          holder_name: "Alex",
          pizza_count: 5,
          people_count: 5,
          placed_at: null,
          arrived_at: null,
        },
      ],
      { nowMs: Date.parse(STATES.portrait.time), time: () => "05:00", names: false },
    );
    out.set("food_status", { ...food, view: { ...food.view, ...view } });
    // Pizza is here, with no time to lead and the longest pickup note pizza takes: the state of
    // the strip the issue's shot shows (`claim-food-long`, test/stack/food.mjs).
    const name = "Pizzeria Napoletana della Nonna Maria";
    const here = `Pizza is here · collect at the long table by the stage, left of the bar, under the screen by the side door.`;
    const [row] = (view?.orders ?? []) as Record<string, unknown>[];
    out.set("food_here", {
      ...food,
      view: {
        ...food.view,
        ...view,
        big_label: null,
        big_text: null,
        state: "arrived",
        pizzeria_name: name,
        orders: [
          { ...row, state: "arrived", pizzeria_name: name, status_text: here, detail_text: here },
        ],
      },
    });
  }
  // Right now with all three counts and their peaks, as the bot sends them (test/stack/handed.mjs,
  // SAMPLE): the fullest it gets.
  const stats = out.get("stats");
  if (stats !== undefined)
    out.set("stats_full", {
      ...stats,
      view: {
        ...stats.view,
        members: 1240,
        online: 218,
        in_voice: 38,
        checked_in: 164,
        online_trend: "up",
        in_voice_trend: "flat",
        online_peak: { count: 231, at: "2026-03-14T23:30:00Z", time_text: "01:30" },
        in_voice_peak: { count: 64, at: "2026-03-14T21:00:00Z", time_text: "23:00" },
      },
    });
  // The demo's run of show: what runs now beside a delayed next, each its own column in portrait.
  const agenda = out.get("agenda_now");
  if (agenda !== undefined) {
    const item = (id: string, name: string, state: string, more: Record<string, unknown>) => ({
      id,
      name,
      state,
      ends_text: null,
      ends_at: null,
      delay_minutes: 0,
      kind: "other",
      ...more,
    });
    const items = [
      item("a", "Dinner", "now", {
        starts_text: "10:30",
        ends_text: "11:55",
        starts_at: "2026-11-25T10:30:00Z",
        ends_at: "2026-11-25T11:55:00Z",
        location: "Café",
      }),
      item("b", "Demo Game Cup, semis", "next", {
        starts_text: "12:15",
        starts_at: "2026-11-25T12:15:00Z",
        delay_minutes: 15,
        location: "Stage",
      }),
    ];
    out.set("agenda_demo", { ...agenda, view: { ...agenda.view, items, later: [] } });
  }
  return out;
}
const ENTRIES = entries();

/**
 * The lines a widget's text stands on, across the box and each piece's own, summed (box-grow.ts
 * counts them the same way).
 */
function linesIn(w: Element): [number, number] {
  const count = (spans: [number, number][]): number => {
    spans.sort((a, b) => a[0] - b[0]);
    let lines = 0;
    let foot = -Infinity;
    for (const [top, bottom] of spans) {
      if ((top + bottom) / 2 > foot) {
        lines += 1;
        foot = bottom;
      } else foot = Math.max(foot, bottom);
    }
    return lines;
  };
  const range = document.createRange();
  const all: [number, number][] = [];
  let wraps = 0;
  const walk = document.createTreeWalker(w, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n !== null; n = walk.nextNode()) {
    if ((n.textContent ?? "").trim() === "" || n.parentElement?.checkVisibility() !== true)
      continue;
    range.selectNodeContents(n);
    const own: [number, number][] = [];
    for (const r of range.getClientRects()) if (r.height > 0) own.push([r.top, r.bottom]);
    wraps += count(own);
    all.push(...own);
  }
  return [count(all), wraps];
}

interface Drawn {
  /** The font size of each kind of text the widget draws, by its class. */
  sizes: Record<string, number>;
  smallest: number;
  biggest: number;
  over: boolean;
  clipped: string[];
  /** The lines its text stands on (across the box, each piece's), and at the screen's unit. */
  lines: [number, number];
  plainLines: [number, number];
}

/**
 * `type` alone in region `box` of the `kind` fixture, drawn at `size`; with `rows`, the box that
 * tall (the rail with Right now's rows, which Portrait gives it while Right now waits).
 */
async function drawn(
  kind: "landscape" | "portrait" | "dashboard",
  size: [number, number],
  box: string,
  type: string,
  rows?: number,
): Promise<Drawn> {
  if (browser === undefined || code === undefined) throw new Error("no browser");
  const state = structuredClone(STATES[kind]);
  if (!state.regions.some((r) => r.id === box)) throw new Error(`no ${box} in ${kind}`);
  const entry = ENTRIES.get(type);
  if (entry === undefined) throw new Error(`no ${type} entry`);
  // The player keeps a type in one box at a time (turns.ts): the others leave it out.
  const drawnType = entry.widget;
  for (const r of state.regions) {
    if (r.id === box) Object.assign(r, { widgets: [entry], order: [0], rotation: "sequence" });
    else if (r.widgets.some((w) => w.widget === drawnType)) {
      r.widgets = r.widgets.filter((w) => w.widget !== drawnType);
      r.order = r.widgets.map((_, i) => i);
    }
  }
  if (rows !== undefined) {
    const grown = state.regions.find((r) => r.id === box) as Region;
    grown.area = { ...grown.area, rows };
    state.regions = state.regions.filter((r) => r.id !== "right_now");
  }
  const page = await screenPage(browser, code, size, Date.parse(state.time), await FONTS);
  await draw(page, state);
  // The slots' fade, then the fits a tick makes.
  await page.waitForTimeout(800);
  await tick(page, 0);
  await tick(page, 0);
  const sel = `.canccu-region--${box} > .canccu-widget--${drawnType}`;
  const out = await page.$eval(sel, (w) => {
    const sizes: Record<string, number> = {};
    let smallest = Infinity;
    let biggest = 0;
    const walk = document.createTreeWalker(w, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n !== null; n = walk.nextNode()) {
      const el = n.parentElement;
      if (el === null || (n.textContent ?? "").trim() === "" || !el.checkVisibility()) continue;
      if (el.getBoundingClientRect().height === 0) continue;
      const px = parseFloat(getComputedStyle(el).fontSize);
      const key = [...el.classList].find((c) => c.startsWith("canccu-widget__")) ?? el.tagName;
      sizes[key] = Math.max(sizes[key] ?? 0, px);
      smallest = Math.min(smallest, px);
      biggest = Math.max(biggest, px);
    }
    const over = w.scrollHeight > w.clientHeight + 1 || w.scrollWidth > w.clientWidth + 1;
    return { sizes, smallest, biggest, over };
  });
  const { samples } = await page.evaluate(collectSamples);
  const count = `(${linesIn.toString()})(document.querySelector(${JSON.stringify(sel)}))`;
  const lines = await page.evaluate<[number, number]>(count);
  await page.$eval(sel, (w: HTMLElement) => w.style.removeProperty("--canccu-u"));
  const plainLines = await page.evaluate<[number, number]>(count);
  await page.close();
  return {
    ...out,
    clipped: samples.filter((s) => s.clipped).map((s) => s.text),
    lines,
    plainLines,
  };
}

/** The header's and the ticker's type, by class. */
async function bands(kind: "landscape" | "portrait", size: [number, number]) {
  if (browser === undefined || code === undefined) throw new Error("no browser");
  const state = STATES[kind];
  const page = await screenPage(browser, code, size, Date.parse(state.time), await FONTS);
  await draw(page, state);
  await page.waitForTimeout(800);
  await tick(page, 0);
  const px = (sel: string) => page.$eval(sel, (el) => parseFloat(getComputedStyle(el).fontSize));
  const out = {
    name: await px(".canccu-widget--logo .canccu-widget__name"),
    time: await px(".canccu-widget--clock .canccu-widget__big"),
    date: await px(".canccu-widget--clock .canccu-widget__meta"),
    ticker: await px(".canccu-widget--ticker .canccu-widget__run"),
  };
  const nameCut = await page.$eval(
    ".canccu-widget--logo .canccu-widget__name",
    (el) => el.scrollWidth > el.clientWidth + 1,
  );
  const { samples } = await page.evaluate(collectSamples);
  await page.close();
  return { ...out, nameCut, clipped: samples.filter((s) => s.clipped).map((s) => s.text) };
}

const HD: [number, number] = [1080, 1920];
const LANDSCAPE: [number, number] = [1920, 1080];

describe.skipIf(browser === undefined)("Portrait's type (#984)", { timeout: 180_000 }, () => {
  // #1030 (plan D5, the PO's C4): portrait takes landscape's type scale. Its taller ticker band
  // takes the title step (5.5u against landscape's band 4.4u; #984 drew it 4/3 larger), and the
  // header draws as landscape's (#984 grew it).
  it("draws the ticker a step larger than landscape, the header as landscape's", async () => {
    const wide = await bands("landscape", LANDSCAPE);
    const tall = await bands("portrait", HD);
    expect(tall.ticker).toBeCloseTo((wide.ticker * 5.5) / 4.4, 0);
    expect(tall.time).toBeGreaterThanOrEqual(wide.time - 0.5);
    expect(tall.date).toBeGreaterThanOrEqual(wide.date - 0.5);
    // The event's name is never cut short to grow.
    expect(tall.name).toBeGreaterThanOrEqual(wide.name - 0.5);
    expect(tall.nameCut).toBe(false);
    expect(tall.clipped).toEqual([]);
    // 4K is the same screen: every size doubles.
    const uhd = await bands("portrait", [2160, 3840]);
    for (const part of ["name", "time", "date", "ticker"] as const)
      expect(uhd[part] / tall[part], part).toBeCloseTo(2, 1);
  });

  // The boxes below the hero, and the landscape box of about the same area each is compared
  // with (~/handover box audit, "Box sizes"): Portrait's rail (1080 × 360) with the Pulse's rail
  // (640 × 540), its half venue rail with the Pulse's venue rail, and Right now's strip
  // (1080 × 240) with a Dashboard box (640 × 450).
  const PULSE = "landscape";
  const DASH = "dashboard";
  // Type that scales to its box scales with the square root of the box's area: the strip is a
  // tenth smaller than a Dashboard box, its nearest landscape box, so it is held to about 0.95 of
  // that box's sizes. The rail and venue rail have their comparators' area, and get no factor.
  const AREA = Math.sqrt((1080 * 240) / (640 * 450));
  const CASES: [string, string, typeof PULSE | typeof DASH, string][] = [
    ["rail", "agenda_now", PULSE, "rail"],
    ["rail", "countdown", PULSE, "rail"],
    ["rail", "stats", PULSE, "rail"],
    ["rail", "voice_rooms", PULSE, "rail"],
    ["right_now", "stats", DASH, "rail"],
    ["right_now", "stats_full", DASH, "rail"],
    ["rail", "stats_full", PULSE, "rail"],
    ["right_now", "voice_rooms", DASH, "rail"],
    ["right_now", "agenda_now", DASH, "rail"],
    ["right_now", "agenda_demo", DASH, "rail"],
    ["rail", "agenda_demo", PULSE, "rail"],
    ["venue_rail", "venue_info", PULSE, "venue_rail"],
    ["venue_rail", "food_status", PULSE, "venue_rail"],
    ["rail", "agenda_timeline", PULSE, "rail"],
  ];
  // #1030: the type scale's whole steps (plan D5). Right now's strip (240 px at 1080) holds its three
  // numbers with their two-line peaks at the title step, not number's 8u, so they step down one.
  const STEPPED: Record<string, number> = { "right_now stats_full canccu-widget__big": 5.5 };
  it.each(CASES)(
    "draws %s's %s no smaller than landscape's, whole",
    async (box, type, kind, wideBox) => {
      const wide = await drawn(kind, LANDSCAPE, wideBox, type);
      const tall = await drawn("portrait", HD, box, type);
      expect(tall.over).toBe(false);
      // Larger type never wraps a line the screen's own unit kept whole.
      expect(tall.lines[0]).toBeLessThanOrEqual(tall.plainLines[0]);
      expect(tall.lines[1]).toBeLessThanOrEqual(tall.plainLines[1]);
      expect(tall.clipped).toEqual([]);
      expect(tall.smallest).toBeGreaterThanOrEqual(27);
      for (const [part, px] of Object.entries(wide.sizes))
        if (part in tall.sizes && !(`${box} ${type} ${part}` in STEPPED))
          expect(tall.sizes[part], part).toBeGreaterThanOrEqual(
            px * (kind === DASH ? AREA : 1) - 0.5,
          );
      for (const [key, units] of Object.entries(STEPPED))
        if (key.startsWith(`${box} ${type} `))
          expect(tall.sizes[key.split(" ")[2] as string]).toBeCloseTo(units * 9.84, 0);
    },
  );

  // The rail with Right now's rows (5 rows), as the demo's Pulse draws it before the bot's counts.
  it.each(["agenda_demo", "agenda_now", "stats", "voice_rooms"])(
    "keeps the rail's %s whole in its taller box",
    async (type) => {
      const tall = await drawn("portrait", HD, "rail", type, 5);
      expect(tall.over).toBe(false);
      expect(tall.clipped).toEqual([]);
      expect(tall.lines[0]).toBeLessThanOrEqual(tall.plainLines[0]);
      expect(tall.lines[1]).toBeLessThanOrEqual(tall.plainLines[1]);
    },
  );

  it.each([
    ["right_now", "stats", DASH, "rail"],
    ["rail", "stats", PULSE, "rail"],
    ["venue_rail", "venue_info", PULSE, "venue_rail"],
    // The food box the issue names is the strip across a portrait screen (a claim), Right now's
    // box here; the half-width venue rail has landscape's rail's area and less height, so it
    // holds landscape's size (the case above) and has no room to grow.
    ["right_now", "food_status", DASH, "rail"],
    ["right_now", "food_here", DASH, "rail"],
    ["rail", "agenda_timeline", PULSE, "rail"],
    // #1030 (plan D5): on landscape's type scale, not grown into the room its box has (#984).
  ] as const)(
    "draws %s's %s on landscape's scale, its largest no smaller",
    async (box, type, kind, wideBox) => {
      const wide = await drawn(kind, LANDSCAPE, wideBox, type);
      const tall = await drawn("portrait", HD, box, type);
      expect(tall.biggest).toBeGreaterThanOrEqual(wide.biggest - 0.5);
      const uhd = await drawn("portrait", [2160, 3840], box, type);
      expect(uhd.biggest / tall.biggest).toBeCloseTo(2, 1);
    },
  );
});
