/// <reference lib="dom" />
/**
 * The Dashboard's pool boxes as Chromium draws them (#977), where the heights are real: "Playing
 * now" lists at least 5 games in every box it lands in, a wide box (Online over Voice's cells,
 * 1280 × 450) keeps its rows, and the hero's turn marks never cover a widget's content.
 */
import { readFile } from "node:fs/promises";
import { afterAll, describe, expect, it } from "vitest";
import { buildRegions } from "../src/compose/build.js";
import { ALL_LIVE, POOL_NOW, liveFacts, playing } from "./pool-facts.js";
import { bundle, draw, fontFace, launch, screenPage, tick } from "./player-browser.js";

interface Region {
  id: string;
  role: string | null;
  area: Record<string, number>;
  order: number[];
  rotation: string;
  widgets: unknown[];
}

const STATE = JSON.parse(
  await readFile(new URL("fixtures/dashboard-state.json", import.meta.url), "utf8"),
) as { time: string; regions: Region[] };

/**
 * One font on every machine (as box-fill-kit's): the player's `system-ui` is a much wider face on
 * the CI runner, and the room measured here is the header's or the box's.
 */
const FONTS = Promise.all([
  fontFace("level-up", "exo-2-500.woff2", "t-body"),
  fontFace("level-up", "chakra-petch-700.woff2", "t-display"),
]).then(
  (faces) =>
    faces.join("") +
    ':root{--lanstage-font-body:"t-body";--lanstage-font-heading:"t-display";--lanstage-font-display:"t-display"}',
);

const browser = await launch();
const code = browser === undefined ? undefined : await bundle();
afterAll(async () => {
  await browser?.close();
});

/** Each pool widget's composed entry, its view as compose gives it, with `games` games playing. */
function entries(games: number): Map<string, Record<string, unknown>> {
  const facts = { ...liveFacts(ALL_LIVE), playing: playing(games) };
  const { regions } = buildRegions({
    zone: { key: "main", layoutId: "dashboard", regions: {} },
    windowLayoutId: null,
    themeLayouts: [],
    portrait: false,
    facts,
  });
  const out = new Map<string, Record<string, unknown>>();
  for (const r of regions)
    for (const w of r.widgets) out.set(w.widget, { ...w, dwell_seconds: 45 });
  return out;
}

/** The Dashboard's box shapes a pool widget lands in, at 1920 × 1080. */
const BOXES = {
  "hero 4×5": { role: "hero", area: { column: 1, row: 2, columns: 4, rows: 5 } },
  "box 4×5": { role: null, area: { column: 5, row: 7, columns: 4, rows: 5 } },
  "wide 8×5": { role: null, area: { column: 5, row: 2, columns: 8, rows: 5 } },
  "wide 12×5": { role: null, area: { column: 1, row: 7, columns: 12, rows: 5 } },
  "grown hero 8×10": { role: "hero", area: { column: 1, row: 2, columns: 8, rows: 10 } },
} as const;

interface Drawn {
  fits: boolean;
  games: number;
  /** How far the lowest drawn text reaches under the top of the turn marks, in px. */
  under: number;
  /** The smallest drawn type, in px. */
  smallest: number;
}

/**
 * Widget `type` drawn in a box of `shape`; a hero turns between it and a second widget, so it
 * draws its turn marks.
 */
async function drawn(type: string, shape: keyof typeof BOXES, games = 8): Promise<Drawn> {
  if (browser === undefined || code === undefined) throw new Error("no browser");
  const views = entries(games);
  const state = structuredClone(STATE);
  const box = BOXES[shape];
  state.regions = state.regions.filter((r) => r.id !== "rail");
  const hero = state.regions.find((r) => r.id === "hero") as Region;
  hero.id = box.role === "hero" ? "hero" : "right_now";
  hero.role = box.role;
  hero.area = box.area;
  hero.rotation = "sequence";
  const other = type === "stats" ? "voice_rooms" : "stats";
  hero.widgets = [views.get(type), views.get(other)];
  hero.order = [0, 1];
  // At the start of the shown widget's turn: on the epoch, as the cycle is anchored.
  const at = Math.ceil(POOL_NOW.getTime() / 90_000) * 90_000;
  const page = await screenPage(browser, code, [1920, 1080], at, await FONTS);
  await draw(page, state);
  await page.waitForTimeout(400);
  await tick(page, 0);
  const out = await page.$eval(`.lanstage-region > .lanstage-widget--${type}`, (w) => {
    const marks = w.parentElement?.querySelector(".lanstage-rotation");
    const top = marks?.getBoundingClientRect().top ?? Infinity;
    // The lowest box that holds text: a row or a line, as laid out (a big line's ink may reach a
    // little past its own box, as line-height 1 sets it).
    let lowest = -Infinity;
    let smallest = Infinity;
    const walk = document.createTreeWalker(w, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n !== null; n = walk.nextNode()) {
      const el = n.parentElement;
      if (el === null || (n.textContent ?? "").trim() === "") continue;
      const r = el.getBoundingClientRect();
      if (r.height === 0 || !el.checkVisibility()) continue;
      lowest = Math.max(lowest, r.bottom);
      smallest = Math.min(smallest, parseFloat(getComputedStyle(el).fontSize));
    }
    const rows = [
      ...w.querySelectorAll(".lanstage-widget__row:not(.lanstage-widget__row--others)"),
    ];
    return {
      fits: w.scrollHeight <= w.clientHeight + 1,
      games: rows.filter((r) => getComputedStyle(r).display !== "none").length,
      under: marks === null || marks === undefined ? 0 : lowest - top,
      smallest,
    };
  });
  await page.close();
  return out;
}

describe.skipIf(browser === undefined)("the Dashboard's pool boxes", { timeout: 120_000 }, () => {
  for (const shape of Object.keys(BOXES) as (keyof typeof BOXES)[]) {
    // The redesign's banners (#1088, frame r2-10c, which supersedes #977's five rows): at least
    // two banners at their floor, the rest folded into "+N more games".
    it(`lists at least 2 of 8 games playing in a ${shape}, and no fewer of 5`, async () => {
      const eight = await drawn("now_playing", shape, 8);
      expect(eight.fits).toBe(true);
      expect(eight.games).toBeGreaterThanOrEqual(2);
      // The stack's readable floor: 2.5 % of the screen's short side (test/stack/readability.mjs).
      expect(eight.smallest).toBeGreaterThanOrEqual(27);
      const five = await drawn("now_playing", shape, 5);
      expect(five.games).toBeGreaterThanOrEqual(eight.games);
    });
  }

  it.each(["now_playing", "top_games", "agenda_now", "voice_rooms", "stats", "agenda_timeline"])(
    "keeps the hero's turn marks off the text of %s",
    async (type) => {
      for (const shape of ["hero 4×5", "grown hero 8×10"] as const) {
        const { under, smallest } = await drawn(type, shape);
        expect(under, shape).toBeLessThanOrEqual(0);
        expect(smallest, shape).toBeGreaterThanOrEqual(27);
      }
    },
  );
});
