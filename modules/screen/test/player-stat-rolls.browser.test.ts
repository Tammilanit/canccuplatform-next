/// <reference lib="dom" />
/**
 * Rolls and slides on the stats boxes (#1183, clips 05 and 06; contracts/theming.md, Motion
 * vocabulary): Right now's online and in voice roll though each carries its trend marker; Top
 * games' hours roll; the rows of Top games and Voice rooms slide past each other on a re-order;
 * and Voice rooms keeps its type step after a change. The reel's hands, on the Pulse at lively.
 */
import { readFile } from "node:fs/promises";
import { afterAll, describe, expect, it } from "vitest";
import type { Page } from "playwright-core";
import { bundle, draw, launch, screenPage, tick } from "./player-browser.js";

interface State {
  state_version: number;
  time: string;
  display: Record<string, unknown>;
  regions: { id: string; order: number[]; widgets: { view: Record<string, unknown> }[] }[];
}
const PULSE = (
  JSON.parse(await readFile(new URL("fixtures/pulse-states.json", import.meta.url), "utf8")) as {
    landscape: State;
  }
).landscape;

const browser = await launch();
const code = browser === undefined ? undefined : await bundle();
afterAll(async () => {
  await browser?.close();
});

type View = Record<string, unknown>;

/** `widget` in the Pulse's `at` box drawing `first`, then one version on drawing `next`. */
async function change(widget: string, first: View, next: View, at = "hero"): Promise<Page> {
  if (browser === undefined || code === undefined) throw new Error("no browser");
  const state = { ...structuredClone(PULSE), time: new Date().toISOString() };
  state.display = { ...state.display, motion_level: "lively" };
  const hero = state.regions.find((r) => r.id === at);
  if (hero === undefined) throw new Error(`the fixture has no ${at}`);
  const box = (view: View) => ({
    widget,
    template: null,
    embed: null,
    dwell_seconds: 45,
    stale_after_seconds: null,
    view: { qr: null, stale: false, empty: false, ...view },
  });
  hero.order = [0];
  hero.widgets = [box(first)];
  const page = await screenPage(browser, code, [1920, 1080], Date.parse(state.time), "");
  await draw(page, state);
  await tick(page, 0);
  const later = structuredClone(state);
  later.state_version += 1;
  const region = later.regions.find((r) => r.id === at);
  if (region !== undefined) region.widgets = [box(next)];
  await page.evaluate(() => {
    (window as unknown as { lanstageSizes: string[] }).lanstageSizes = [
      ...document.querySelectorAll(".lanstage-widget--voice_rooms .lanstage-widget__name"),
    ].map((n) => getComputedStyle(n).fontSize);
  });
  await draw(page, later);
  await tick(page, 0);
  return page;
}

/** The texts of the elements now rolling. */
const rolling = (page: Page) =>
  page.$$eval(".lanstage-fx--roll", (els) => els.map((e) => e.textContent.trim()));

/** The names of the rows a script animation moves (the slide), and the rows' order. */
const sliding = (page: Page, row: string) =>
  page.$$eval(row, (rows) =>
    rows
      .filter((r) => r.getAnimations().some((a) => !(a instanceof CSSAnimation)))
      .map((r) => r.querySelector(".lanstage-widget__name")?.textContent.trim() ?? ""),
  );

const GAMES = [
  { game_id: "g_1", name: "Demo Game", rank: 1, hours: 412, level: 10, move: "flat" },
  { game_id: "g_2", name: "Demo Racer", rank: 2, hours: 230, level: 6, move: "flat" },
  { game_id: "g_3", name: "Demo Quest", rank: 3, hours: 220, level: 5, move: "flat" },
];
const TOP_A = [
  GAMES[0],
  { ...GAMES[2], rank: 2, hours: 241, move: "up", moved: 1 },
  { ...GAMES[1], rank: 3, move: "down", moved: 1 },
];
const ROOMS = (counts: [string, number][]) => ({
  rooms: counts.map(([name, member_count]) => ({ name, member_count })),
});
// Lobby 2 fills up past a match room, and the last room's count rolls at the box's foot, where a
// fit measured mid-roll took the count for an overflow (the reel's clip 06).
const VOICE_A = ROOMS([["Lobby", 15], ["Lobby 2", 9], ["Match 3 · Team A", 5], ["Match 3 · Team B", 4]]); // prettier-ignore
const VOICE_B = ROOMS([["Lobby", 15], ["Match 3 · Team A", 10], ["Lobby 2", 9], ["Match 3 · Team B", 5]]); // prettier-ignore

describe.skipIf(browser === undefined)("the stats boxes on a change", () => {
  it("roll Right now's online and in voice, trend marks and all", async () => {
    const first = { online: 230, online_trend: "up", in_voice: 40, in_voice_trend: "up", checked_in: 171 }; // prettier-ignore
    const page = await change("stats", first, { ...first, online: 247, in_voice: 44 });
    try {
      expect((await rolling(page)).sort()).toEqual(["247", "44"]);
    } finally {
      await page.close();
    }
  });

  it("roll Top games' hours and slide its rows past each other", async () => {
    const page = await change("top_games", { window_hours: 24, games: GAMES }, { window_hours: 24, games: TOP_A }); // prettier-ignore
    try {
      expect((await rolling(page)).some((t) => t.startsWith("241 h"))).toBe(true);
      expect((await sliding(page, ".lanstage-widget__row")).sort()).toEqual(["Demo Quest", "Demo Racer"]); // prettier-ignore
    } finally {
      await page.close();
    }
  });

  it("slide Voice rooms' rows and keep its type step", async () => {
    // In the rail, a box as small as the Dashboard's, where the rows take a smaller step to fit.
    const page = await change("voice_rooms", VOICE_A, VOICE_B, "rail");
    try {
      expect((await sliding(page, ".lanstage-widget__row")).sort()).toEqual(["Lobby 2", "Match 3 · Team A"]); // prettier-ignore
      // The rolls, the sweep and the slide played out, and the fits run again.
      for (const step of [100, 1000, 1000]) {
        await page.waitForTimeout(800);
        await tick(page, step);
      }
      const sizes = await page.$$eval(
        ".lanstage-widget--voice_rooms .lanstage-widget__name",
        (ns) => ns.map((n) => getComputedStyle(n).fontSize),
      );
      const before = await page.evaluate(() => (window as unknown as { lanstageSizes: string[] }).lanstageSizes); // prettier-ignore
      expect(sizes).toEqual(before);
    } finally {
      await page.close();
    }
  });
});
