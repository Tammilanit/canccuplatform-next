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
import { collectSamples } from "./stack/readability.mjs";
import { ALL_LIVE, liveFacts } from "./pool-facts.js";
import { bundle, draw, launch, screenPage, tick } from "./player-browser.js";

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
) as { landscape: State; portrait: State };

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
      if (w.widget === "stats" || w.widget === "voice_rooms") out.set(w.widget, w as Entry);
  return out;
}
const ENTRIES = entries();

interface Drawn {
  /** The font size of each kind of text the widget draws, by its class. */
  sizes: Record<string, number>;
  smallest: number;
  biggest: number;
  over: boolean;
  clipped: string[];
}

/** `type` alone in region `box` of the `kind` fixture, drawn at `size`. */
async function drawn(
  kind: "landscape" | "portrait",
  size: [number, number],
  box: string,
  type: string,
): Promise<Drawn> {
  if (browser === undefined || code === undefined) throw new Error("no browser");
  const state = structuredClone(STATES[kind]);
  if (!state.regions.some((r) => r.id === box)) throw new Error(`no ${box} in ${kind}`);
  const entry = ENTRIES.get(type);
  if (entry === undefined) throw new Error(`no ${type} entry`);
  // The player keeps a type in one box at a time (turns.ts): the others leave it out.
  for (const r of state.regions) {
    if (r.id === box) Object.assign(r, { widgets: [entry], order: [0], rotation: "sequence" });
    else if (r.widgets.some((w) => w.widget === type)) {
      r.widgets = r.widgets.filter((w) => w.widget !== type);
      r.order = r.widgets.map((_, i) => i);
    }
  }
  const page = await screenPage(browser, code, size, Date.parse(state.time));
  await draw(page, state);
  // The slots' fade, then the fits a tick makes.
  await page.waitForTimeout(800);
  await tick(page, 0);
  await tick(page, 0);
  const out = await page.$eval(`.canccu-region--${box} > .canccu-widget--${type}`, (w) => {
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
  await page.close();
  return { ...out, clipped: samples.filter((s) => s.clipped).map((s) => s.text) };
}

/** The header's and the ticker's type, by class. */
async function bands(kind: "landscape" | "portrait", size: [number, number]) {
  if (browser === undefined || code === undefined) throw new Error("no browser");
  const state = STATES[kind];
  const page = await screenPage(browser, code, size, Date.parse(state.time));
  await draw(page, state);
  await page.waitForTimeout(800);
  await tick(page, 0);
  const px = (sel: string) =>
    page.$eval(sel, (el) => parseFloat(getComputedStyle(el).fontSize));
  const out = {
    name: await px(".canccu-widget--logo .canccu-widget__name"),
    time: await px(".canccu-widget--clock .canccu-widget__big"),
    date: await px(".canccu-widget--clock .canccu-widget__meta"),
    ticker: await px(".canccu-widget--ticker .canccu-widget__run"),
  };
  const { samples } = await page.evaluate(collectSamples);
  await page.close();
  return { ...out, clipped: samples.filter((s) => s.clipped).map((s) => s.text) };
}

const HD: [number, number] = [1080, 1920];
const LANDSCAPE: [number, number] = [1920, 1080];

describe.skipIf(browser === undefined)("Portrait's type (#984)", { timeout: 180_000 }, () => {
  it("draws the header and the ticker 4/3 larger than landscape, and nothing cut", async () => {
    const wide = await bands("landscape", LANDSCAPE);
    const tall = await bands("portrait", HD);
    for (const part of ["name", "time", "date", "ticker"] as const)
      expect(tall[part], part).toBeCloseTo((wide[part] * 4) / 3, 0);
    expect(tall.clipped).toEqual([]);
    // 4K is the same screen: every size doubles.
    const uhd = await bands("portrait", [2160, 3840]);
    for (const part of ["name", "time", "date", "ticker"] as const)
      expect(uhd[part] / tall[part], part).toBeCloseTo(2, 1);
  });

  // The boxes below the hero, and the landscape box the widget is compared with.
  const CASES: [string, string, string][] = [
    ["rail", "agenda_now", "rail"],
    ["rail", "countdown", "rail"],
    ["rail", "stats", "rail"],
    ["rail", "voice_rooms", "rail"],
    ["right_now", "stats", "rail"],
    ["right_now", "voice_rooms", "rail"],
    ["right_now", "agenda_now", "rail"],
    ["venue_rail", "venue_info", "venue_rail"],
  ];
  it.each(CASES)("draws %s's %s no smaller than landscape's, whole", async (box, type, wideBox) => {
    const wide = await drawn("landscape", LANDSCAPE, wideBox, type);
    const tall = await drawn("portrait", HD, box, type);
    expect(tall.over).toBe(false);
    expect(tall.clipped).toEqual([]);
    expect(tall.smallest).toBeGreaterThanOrEqual(27);
    for (const [part, px] of Object.entries(wide.sizes))
      if (part in tall.sizes) expect(tall.sizes[part], part).toBeGreaterThanOrEqual(px - 0.5);
  });

  it.each([
    ["right_now", "stats", "rail"],
    ["rail", "agenda_now", "rail"],
    ["venue_rail", "venue_info", "venue_rail"],
  ])("grows %s's %s with the room its box has", async (box, type, wideBox) => {
    const wide = await drawn("landscape", LANDSCAPE, wideBox, type);
    const tall = await drawn("portrait", HD, box, type);
    expect(tall.biggest).toBeGreaterThan(wide.biggest * 1.05);
    const uhd = await drawn("portrait", [2160, 3840], box, type);
    expect(uhd.biggest / tall.biggest).toBeCloseTo(2, 1);
  });
});
