/// <reference lib="dom" />
/**
 * Playing now as banner rows (#1088; frames r3-10a, r2-10b, r2-10c and r2-10d in
 * docs/design/screen-redesign/): each game a banner no lower than the frames' floor (112 px in a
 * hero, 92 px in a box, at 1920 × 1080), sorted by players; the games that do not fit fold into
 * one last row, "+N more games" with the players they hold.
 */
import { layoutProblems } from "@canccu/ui/layout-guard.js";
import type { LayoutProblem } from "@canccu/ui/layout-guard.js";
import { afterAll, describe, expect, it } from "vitest";
import type { Box } from "./box-fill-kit.js";
import { inBox, poolEntry, start, stop } from "./box-fill-kit.js";

const browser = await start();
afterAll(stop);

interface Drawn {
  rows: { name: string; height: number; players: number; cut: boolean }[];
  hidden: number[];
  more: { name: string; meta: string } | null;
  over: boolean;
}

const drawn = (box: Box, games: number): Promise<Drawn> =>
  inBox(box, { entry: poolEntry("now_playing", games) }, (page) =>
    page.evaluate(() => {
      const el = document.querySelector<HTMLElement>(".canccu-widget--now_playing");
      if (el === null) throw new Error("no Playing now");
      const count = (row: Element) =>
        parseFloat(row.querySelector(".canccu-widget__meta")?.textContent ?? "") || 0;
      const games = [...el.querySelectorAll<HTMLElement>(".canccu-widget__row:not(.canccu-widget__row--others)")]; // prettier-ignore
      const shown = games.filter((r) => r.getClientRects().length > 0);
      const more = el.querySelector<HTMLElement>(".canccu-widget__row--others");
      const visible = more !== null && more.getClientRects().length > 0;
      return {
        rows: shown.map((r) => {
          const name = r.querySelector<HTMLElement>(".canccu-widget__name");
          return {
            name: name?.textContent ?? "",
            height: r.getBoundingClientRect().height,
            players: count(r),
            cut: name !== null && name.scrollWidth > name.clientWidth + 1,
          };
        }),
        hidden: games.filter((r) => r.getClientRects().length === 0).map(count),
        more: visible
          ? {
              name: more.querySelector(".canccu-widget__name")?.textContent ?? "",
              meta: more.querySelector(".canccu-widget__meta")?.textContent ?? "",
            }
          : null,
        over: el.scrollHeight > el.clientHeight + 1,
      };
    }),
  );

describe.skipIf(browser === undefined)("Playing now as banners", { timeout: 120_000 }, () => {
  it.each([
    ["Pulse hero", 5, 5, 112],
    ["Pulse hero", 8, 5, 112],
    ["Dashboard box", 8, 2, 92],
    ["Pulse rail", 8, 3, 92],
  ] as const)("%s with %i games: %i banners at the floor or taller, the rest folded", async (box, games, rows, floor) => {
    const d = await drawn(box, games);
    expect(d.over, "the box holds its rows").toBe(false);
    expect(d.rows.map((r) => r.players), "sorted by players").toEqual([...d.rows.map((r) => r.players)].sort((a, b) => b - a)); // prettier-ignore
    expect(d.rows.length, "banners shown").toBe(rows);
    for (const r of d.rows) {
      expect(r.height, `${r.name}: the banner's floor`).toBeGreaterThanOrEqual(floor - 1);
      expect(r.cut, `${r.name}: never cut`).toBe(false);
    }
    if (d.hidden.length === 0) expect(d.more).toBeNull();
    else {
      expect(d.more?.name).toBe(`+${String(d.hidden.length)} more games`);
      const players = d.hidden.reduce((a, b) => a + b, 0);
      expect(d.more?.meta).toBe(`${String(players)} playing`);
    }
  }); // prettier-ignore
});

describe.skipIf(browser === undefined)("a long game name on a banner", { timeout: 120_000 }, () => {
  const LONG = "Demo Quest: The Long Winter Campaign";
  const GEOMETRY =
    ":root{--canccu-radius:14px;--canccu-border-width:2px;--canccu-gap:1rem;--canccu-safe-inset:48px}";
  const guard: () => LayoutProblem[] = layoutProblems;

  it.each(["Dashboard box", "Pulse rail", "Pulse hero"] as const)(
    "in the %s: whole, smaller or on two lines, never cut (the guard's long-names view)",
    async (box) => {
      const entry = poolEntry("now_playing", 5) as { view: { games: { name: string }[] } };
      entry.view.games = entry.view.games.map((g, i) => (i === 0 ? { ...g, name: LONG } : g));
      const problems = await inBox(box, { entry }, (page) => page.evaluate(guard), GEOMETRY);
      // The kit places every box "outside" its place (player-fit-sweep.browser.test.ts).
      expect(problems.filter((p) => p.check !== "outside").map((p) => `${p.check}: ${p.element}: ${p.detail}`)).toEqual([]); // prettier-ignore
    },
  );
});

describe.skipIf(browser === undefined)("Playing now's heading aside", { timeout: 120_000 }, () => {
  // Frames r3-10a and r2-10c: the hero counts its games and players, a box how many play.
  it.each([
    ["Pulse hero", /^5 games · \d+ players$/],
    ["Dashboard box", /^\d+ playing$/],
  ] as const)("%s says %s", async (box, said) => {
    const aside = await inBox(
      box,
      { entry: poolEntry("now_playing", 5) },
      (page) =>
      page.evaluate(() => document.querySelector<HTMLElement>(".canccu-widget--now_playing .canccu-widget__subtitle")?.innerText.trim() ?? null), // prettier-ignore
    );
    expect(aside).toMatch(said);
  });
});
