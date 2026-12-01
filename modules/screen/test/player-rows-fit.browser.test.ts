/// <reference lib="dom" />
/**
 * Full boxes (#917; player/src/rows-fit.ts): `now_playing` and `top_games` get up to twelve games
 * and draw as many rows as the box holds, in Chromium, where the heights are real. The rows that
 * do not fit fold into "Other games" with their count added, and a list that fits is left whole.
 */
import { readFile } from "node:fs/promises";
import { afterAll, describe, expect, it } from "vitest";
import { bundle, draw, launch, screenPage, tick } from "./player-browser.js";

const STATES = JSON.parse(
  await readFile(new URL("fixtures/pulse-states.json", import.meta.url), "utf8"),
) as {
  landscape: {
    time: string;
    regions: { id: string; area: unknown; order: number[]; rotation: string; widgets: unknown[] }[];
  };
};

const browser = await launch();
const code = browser === undefined ? undefined : await bundle();
afterAll(async () => {
  await browser?.close();
});

const playing = (n: number, others?: number) => ({
  available: true,
  games: Array.from({ length: n }, (_, i) => ({
    game_id: `g_${String(i)}`,
    name: `Demo Game ${String(i + 1)}`,
    players: 30 - i,
  })),
  ...(others === undefined ? {} : { others: { players: others } }),
});

const top = (n: number) => ({
  window_hours: 96,
  games: Array.from({ length: n }, (_, i) => ({
    game_id: `g_${String(i)}`,
    name: `Demo Game ${String(i + 1)}`,
    rank: i + 1,
    hours: 100 - i * 5,
    level: 10 - i,
    move: "flat",
  })),
});

/** The box drawn in a Dashboard-sized region (4×5 cells): its rows, shown or not, and their text. */
async function rowsOf(
  widget: string,
  view: Record<string, unknown>,
  later?: Record<string, unknown>,
) {
  if (browser === undefined || code === undefined) throw new Error("no browser");
  const state = structuredClone(STATES.landscape);
  const hero = state.regions.find((r) => r.id === "hero");
  if (hero === undefined) throw new Error("the fixture has no hero");
  hero.area = { column: 1, row: 7, columns: 4, rows: 5 };
  hero.order = [0];
  hero.widgets = [
    {
      widget,
      template: null,
      embed: null,
      dwell_seconds: 45,
      stale_after_seconds: null,
      view: { qr: null, stale: false, empty: false, ...view },
    },
  ];
  const page = await screenPage(browser, code, [1920, 1080], Date.parse(state.time), "");
  await draw(page, state);
  await page.waitForTimeout(500);
  await tick(page, 0);
  if (later !== undefined) {
    // New data for the same box: it is redrawn in place and must be folded again.
    const next = structuredClone(state);
    const box = next.regions.find((r) => r.id === "hero");
    const first = box?.widgets[0] as { view: Record<string, unknown> };
    first.view = { ...first.view, ...later };
    await draw(page, next);
    await page.waitForTimeout(500);
    await tick(page, 0);
  }
  const drawn = await page.$eval(`.canccu-widget--${widget}`, (box) => ({
    fits: box.scrollHeight <= box.clientHeight,
    rows: [...box.querySelectorAll(".canccu-widget__row")].map((row) => ({
      shown: getComputedStyle(row).display !== "none",
      others: row.classList.contains("canccu-widget__row--others"),
      text: (row.querySelector(".canccu-widget__meta")?.textContent ?? "").trim(),
    })),
  }));
  await page.close();
  return drawn;
}

describe.skipIf(browser === undefined)("full boxes of games", { timeout: 60_000 }, () => {
  it("folds the now playing rows that do not fit into Other games", async () => {
    const drawn = await rowsOf("now_playing", playing(12, 4));
    const games = drawn.rows.filter((r) => !r.others);
    const shown = games.filter((r) => r.shown);
    expect(drawn.fits).toBe(true);
    expect(shown.length).toBeGreaterThan(2);
    expect(shown.length).toBeLessThan(12);
    const folded = games.slice(shown.length).reduce((sum, r) => sum + parseInt(r.text, 10), 0);
    const others = drawn.rows.filter((r) => r.others);
    expect(others).toHaveLength(1);
    expect(others[0]?.shown).toBe(true);
    expect(parseInt(others[0]?.text ?? "", 10)).toBe(4 + folded);
  });

  it("adds an Other games row when the server sent none", async () => {
    const drawn = await rowsOf("top_games", top(12));
    const shown = drawn.rows.filter((r) => !r.others && r.shown);
    expect(drawn.fits).toBe(true);
    expect(shown.length).toBeLessThan(12);
    const others = drawn.rows.filter((r) => r.others);
    expect(others).toHaveLength(1);
    const folded = top(12)
      .games.slice(shown.length)
      .reduce((sum, g) => sum + g.hours, 0);
    expect(others[0]?.text).toBe(`${String(folded)} h`);
  });

  it("folds again when new data is redrawn into the same box", async () => {
    const drawn = await rowsOf("top_games", top(12), { ...top(12), window_hours: 95 });
    const shown = drawn.rows.filter((r) => !r.others && r.shown);
    expect(drawn.fits).toBe(true);
    expect(shown.length).toBeLessThan(12);
    expect(drawn.rows.filter((r) => r.others && r.shown)).toHaveLength(1);
  });

  it("leaves a list that fits whole", async () => {
    const drawn = await rowsOf("now_playing", playing(2));
    expect(drawn.rows.map((r) => r.shown)).toEqual([true, true]);
  });
});
