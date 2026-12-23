/// <reference lib="dom" />
/**
 * Top games' move since each game's last place (#985, #1108), in Chromium, where the look draws
 * the marks: a game whose place never changed shows "–" after its hours (the PO, #1108), and a move
 * up or down keeps its arrow.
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

/** Top games drawn in the Pulse's hero, and `look` read from the page. */
async function drawn<T>(look: (page: import("playwright-core").Page) => Promise<T>): Promise<T> {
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
  try {
    return await look(page);
  } finally {
    await page.close();
  }
}

/** Each row's meta as the look draws it: whether its move mark shows, and the mark's glyph. */
const movesOf = () =>
  drawn((page) => page.$$eval(".lanstage-widget--top_games .lanstage-widget__move", (marks) =>
    marks.map((m) => ({
      shown: getComputedStyle(m).display !== "none",
      text: getComputedStyle(m, "::before").content,
      // The drawn trend marker (#1088): a masked shape, turned for a fall; never a glyph.
      shape: getComputedStyle(m, "::before").maskImage.includes("svg"),
      turned: getComputedStyle(m, "::before").transform !== "none",
    })),
  )); // prettier-ignore

describe.skipIf(browser === undefined)("top games' moves", { timeout: 60_000 }, () => {
  it("draws – for a game whose place never changed, and the arrows for the others", async () => {
    const [flat, up, down] = await movesOf();
    expect(flat).toEqual({ shown: true, text: '"–"', shape: false, turned: false });
    expect(up).toEqual({ shown: true, text: '""', shape: true, turned: false });
    expect(down).toEqual({ shown: true, text: '""', shape: true, turned: true });
  });

  // The lead's plan-vs-build check (frame r2-10c): the bars under the names read as links'
  // underlines. L8 A (#1496): the leader's cover is the card's whole ground, under the stage's
  // veil, and the rows stay text only.
  it("draws no bar under the names, and the leader's art as the whole box's ground", async () => {
    const look = await drawn((page) =>
      page.$eval(".lanstage-widget--top_games", (box) => {
        const art = box.querySelector(":scope > .lanstage-widget__art");
        const b = box.getBoundingClientRect();
        const a = art?.getBoundingClientRect();
        return {
          bars: box.querySelectorAll(".lanstage-widget__row .lanstage-widget__bar").length,
          images: box.querySelectorAll(".lanstage-widget__body img").length,
          art: a === undefined ? null : { right: Math.round(b.right - a.right), left: Math.round(a.left - b.left), mask: art === null ? "" : getComputedStyle(art).maskImage }, // prettier-ignore
        };
      }),
    );
    expect(look.bars).toBe(0);
    expect(look.images).toBe(0);
    // Inside the box's border, edge to edge, with no fade to the left.
    expect(look.art?.right).toBeLessThanOrEqual(3);
    expect(look.art?.left).toBeLessThanOrEqual(3);
    expect(look.art?.mask).toBe("none");
  });
});
