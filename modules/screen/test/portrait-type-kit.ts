/// <reference lib="dom" />
/**
 * The drawing behind player-portrait-type.browser.test.ts (#984, #1030): the fixture's widgets with
 * compose's statistics, drawn in a box of landscape and of portrait in a theme's fonts, and what
 * each draws (its type, its lines, anything cut). Split from the test for the file-size rule.
 */
import { readFile } from "node:fs/promises";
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
    ':root{--lanstage-font-body:"t-body";--lanstage-font-heading:"t-display";--lanstage-font-display:"t-display"}',
);

export const browser = await launch();
const code = browser === undefined ? undefined : await bundle();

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
export async function drawn(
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
  const sel = `.lanstage-region--${box} > .lanstage-widget--${drawnType}`;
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
      const key = [...el.classList].find((c) => c.startsWith("lanstage-widget__")) ?? el.tagName;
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
  await page.$eval(sel, (w: HTMLElement) => w.style.removeProperty("--lanstage-u"));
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
export async function bands(kind: "landscape" | "portrait", size: [number, number]) {
  if (browser === undefined || code === undefined) throw new Error("no browser");
  const state = STATES[kind];
  const page = await screenPage(browser, code, size, Date.parse(state.time), await FONTS);
  await draw(page, state);
  await page.waitForTimeout(800);
  await tick(page, 0);
  const px = (sel: string) => page.$eval(sel, (el) => parseFloat(getComputedStyle(el).fontSize));
  const out = {
    name: await px(".lanstage-widget--logo .lanstage-widget__name"),
    time: await px(".lanstage-widget--clock .lanstage-widget__big"),
    date: await px(".lanstage-widget--clock .lanstage-widget__meta"),
    ticker: await px(".lanstage-widget--ticker .lanstage-widget__run"),
  };
  const nameCut = await page.$eval(
    ".lanstage-widget--logo .lanstage-widget__name",
    (el) => el.scrollWidth > el.clientWidth + 1,
  );
  const { samples } = await page.evaluate(collectSamples);
  await page.close();
  return { ...out, nameCut, clipped: samples.filter((s) => s.clipped).map((s) => s.text) };
}

export const HD: [number, number] = [1080, 1920];
export const LANDSCAPE: [number, number] = [1920, 1080];
