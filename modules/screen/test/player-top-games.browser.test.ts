/// <reference lib="dom" />
/**
 * Top games' move against an hour ago (#985), in Chromium, where the look draws the marks: a game
 * that did not move shows nothing after its hours, as a flat trend draws no mark (contracts/
 * screen.md, Trend arrows), and a move up or down keeps its arrow.
 */
import { readFile } from "node:fs/promises";
import { afterAll, describe, expect, it } from "vitest";
import { bundle, draw, launch, screenPage, tick } from "./player-browser.js";

const STATES = JSON.parse(
  await readFile(new URL("fixtures/pulse-states.json", import.meta.url), "utf8"),
) as {
  landscape: { time: string; regions: { id: string; order: number[]; widgets: unknown[] }[] };
};

const browser = await launch();
const code = browser === undefined ? undefined : await bundle();
afterAll(async () => {
  await browser?.close();
});

const GAMES = [
  { game_id: "g_1", name: "Demo Game 1", rank: 1, hours: 412, level: 10, move: "flat" },
  { game_id: "g_2", name: "Demo Game 2", rank: 2, hours: 300, level: 7, move: "up", moved: 2 },
  { game_id: "g_3", name: "Demo Game 3", rank: 3, hours: 120, level: 3, move: "down", moved: 1 },
];

/** Each row's meta as the look draws it: whether its move mark shows, and the mark's glyph. */
async function movesOf() {
  if (browser === undefined || code === undefined) throw new Error("no browser");
  const state = structuredClone(STATES.landscape);
  const hero = state.regions.find((r) => r.id === "hero");
  if (hero === undefined) throw new Error("the fixture has no hero");
  hero.order = [0];
  hero.widgets = [
    {
      widget: "top_games",
      template: null,
      embed: null,
      dwell_seconds: 45,
      stale_after_seconds: null,
      view: { qr: null, stale: false, empty: false, window_hours: 24, games: GAMES },
    },
  ];
  const page = await screenPage(browser, code, [1920, 1080], Date.parse(state.time), "");
  await draw(page, state);
  await tick(page, 0);
  const moves = await page.$$eval(".canccu-widget--top_games .canccu-widget__move", (marks) =>
    marks.map((m) => ({
      shown: getComputedStyle(m).display !== "none",
      // The drawn trend marker (#1088): a masked shape, turned for a fall; never a glyph.
      shape: getComputedStyle(m, "::before").maskImage.includes("svg"),
      turned: getComputedStyle(m, "::before").transform !== "none",
    })),
  );
  await page.close();
  return moves;
}

describe.skipIf(browser === undefined)("top games' moves", { timeout: 60_000 }, () => {
  it("draws no mark for a game that did not move, and the arrows for the others", async () => {
    const [flat, up, down] = await movesOf();
    expect(flat?.shown).toBe(false);
    expect(up).toEqual({ shown: true, shape: true, turned: false });
    expect(down).toEqual({ shown: true, shape: true, turned: true });
  });
});
