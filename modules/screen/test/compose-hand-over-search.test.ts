// The whole-layout hand-over's bound (#1177): the search stops at SEARCH_LIMIT states and the
// rules' own choice stands, so no zone stalls compose (a built-in composes in under 5 ms).
import { beforeEach, describe, expect, it, vi } from "vitest";
import { joined, mostCells, SEARCH_LIMIT } from "../src/compose/hand-over-search.js";
import type { Offer } from "../src/compose/hand-over-search.js";
import { BUILT_IN_LAYOUTS } from "../src/compose/layouts.js";
import type { Area, LayoutRegion } from "../src/compose/layouts.js";
import { handedOver, isUpright, runs, touchesAboveOrBelow, touchesBeside } from "../src/compose/waiting.js"; // prettier-ignore
import { at, box, overlapping } from "./waiting-kit.js";
import { covers, random, subset, subsets, tiling } from "./waiting-props-kit.js";

// The search as it is, watched: handedOver's calls of it are counted (#1190).
vi.mock("../src/compose/hand-over-search.js", async (original) => {
  const m = await original<typeof import("../src/compose/hand-over-search.js")>();
  return { ...m, mostCells: vi.fn(m.mostCells) };
});
beforeEach(() => {
  vi.mocked(mostCells).mockClear();
});

const cells = (a: Area) => a.columns * a.rows;
/** waiting.ts's legal sides, any layer: a run beside a taker, or above or below it. */
const sides =
  (runAreas: readonly Area[]) =>
  (areas: readonly Area[], left: readonly number[]): Offer[] =>
    left.flatMap((run) =>
      areas.flatMap((a, taker) => {
        const r = runAreas[run] as Area;
        if (touchesBeside(a, r)) return [{ taker, run, rank: 1 }];
        return touchesAboveOrBelow(a, r) ? [{ taker, run, rank: 2 }] : [];
      }),
    );

/** The most cells any hand-over draws, by trying every one: the search with no bound. */
function everyHandOver(takers: readonly Area[], runAreas: readonly Area[]): number {
  const offers = sides(runAreas);
  const seen = new Map<string, number>();
  const go = (by: readonly number[], areas: readonly Area[]): number => {
    const key = by.join();
    const known = seen.get(key);
    if (known !== undefined) return known;
    const left = runAreas.flatMap((_, i) => (by[i] === -1 ? [i] : []));
    let best = 0;
    for (const o of offers(areas, left)) {
      const run = runAreas[o.run] as Area;
      const next = go(
        by.map((t, i) => (i === o.run ? o.taker : t)),
        areas.map((a, i) => (i === o.taker ? joined(a, run) : a)),
      );
      best = Math.max(best, cells(run) + next);
    }
    seen.set(key, best);
    return best;
  };
  return go(
    runAreas.map(() => -1),
    takers,
  );
}

describe("the hand-over's search", () => {
  // Run 0 has no taker, so no choice hands every run and the search tries them all: each of the
  // n others goes to taker 0, taker 1 or the background, 3^n states.
  const choices = (n: number) =>
    mostCells(
      [at(1, 1, 1, 1), at(3, 1, 1, 1)],
      Array.from({ length: n + 1 }, () => at(2, 1, 1, 1)),
      (_, left) => left.filter((run) => run > 0).flatMap((run): Offer[] => [0, 1].map((taker) => ({ taker, run, rank: 1 }))), // prettier-ignore
    );

  it("visits each state once and finds the most cells within its limit", () => {
    expect(3 ** 6).toBeLessThanOrEqual(SEARCH_LIMIT);
    const choice = choices(6);
    expect(choice?.states).toBe(3 ** 6);
    expect(choice?.cells).toBe(6);
    expect(choice?.by[0]).toBe(-1);
  });

  it("gives up past SEARCH_LIMIT states", () => {
    expect(3 ** 7).toBeGreaterThan(SEARCH_LIMIT);
    expect(choices(7)).toBeUndefined();
  });

  it("past the limit, a theme's many boxes keep the rules' hand-over: no box over another", () => {
    // 30 boxes: ten rows of a waiting box between two drawn ones (3^10 states), and a waiting
    // band across the grid that no box can take.
    const regions: LayoutRegion[] = [];
    for (let row = 1; row <= 10; row++) {
      regions.push(box(`a${String(row)}`, at(1, row, 1, 1)));
      regions.push(box(`w${String(row)}`, at(2, row, 1, 1)));
      regions.push(box(`b${String(row)}`, at(3, row, 1, 1)));
    }
    regions.push(box("band", at(1, 11, 3, 1)));
    const waiting = new Set(regions.filter((r) => /^w|band/.test(r.id)).map((r) => r.id));
    const out = handedOver(regions, waiting);
    expect(overlapping(out)).toEqual([]);
    for (const r of out) {
      expect(covers(r.area, (regions.find((o) => o.id === r.id) as LayoutRegion).area)).toBe(true);
    }
    // Of two equal boxes, the first by id takes the run.
    expect(out.find((r) => r.id === "a4")?.area).toEqual(at(1, 4, 2, 1));
  });
});

describe("the search's early stop counts only the runs a hand-over can reach (#1190)", () => {
  // Six rows of a waiting box between two drawn ones: each run goes to the first box beside it.
  const takers = Array.from({ length: 6 }, (_, i) => [at(1, i + 1, 1, 1), at(3, i + 1, 1, 1)]).flat(); // prettier-ignore
  const rowRuns = Array.from({ length: 6 }, (_, i) => at(2, i + 1, 1, 1));

  it("visits no more states with a run that touches no taker and no other run", () => {
    const without = mostCells(takers, rowRuns, sides(rowRuns));
    const away = [...rowRuns, at(6, 1, 2, 2)];
    const withAway = mostCells(takers, away, sides(away));
    expect(withAway?.cells).toBe(without?.cells);
    expect(withAway?.states).toBeDefined();
    expect(withAway?.states).toBeLessThanOrEqual(without?.states ?? 0);
    // Two runs that touch only each other are as far out of reach.
    const pair = [...rowRuns, at(6, 1, 2, 2), at(8, 1, 1, 2)];
    expect(mostCells(takers, pair, sides(pair))?.states).toBe(without?.states);
  });

  it("counts a run that only another run reaches: a taker grown by one meets the next", () => {
    // u, beside r1, takes it first and leaves r2 out; t above takes r1, then r2 under it.
    const takers = [at(1, 1, 2, 1), at(3, 2, 3, 1)];
    const chain = [at(1, 2, 2, 1), at(1, 3, 2, 1)];
    expect(mostCells(takers, chain, sides(chain))).toMatchObject({ cells: 4, by: [0, 0] });
  });

  it("finds the most cells every hand-over draws, wherever the search stays under its limit", () => {
    const rnd = random(1190);
    let searched = 0;
    for (let n = 0; n < 1500; n++) {
      // A tiling with boxes waiting, and some boxes gone, so some runs are out of every reach.
      const regions = tiling(rnd, { columns: 12, rows: 12 }).filter((r) => (r.layer ?? 0) === 0);
      const waiting = subset(rnd, regions);
      const drawn = subset(
        rnd,
        regions.filter((r) => !waiting.includes(r)),
      );
      const runAreas = runs(waiting).map((r) => r.area);
      const takers = drawn.map((r) => r.area);
      const found = mostCells(takers, runAreas, sides(runAreas));
      if (found === undefined) continue;
      searched++;
      const what = JSON.stringify({ takers, runAreas });
      expect(found.cells, what).toBe(everyHandOver(takers, runAreas));
      const handed = found.by.reduce((sum, t, i) => sum + (t === -1 ? 0 : cells(runAreas[i] as Area)), 0); // prettier-ignore
      expect(handed, what).toBe(found.cells);
    }
    expect(searched).toBeGreaterThan(1000);
  });

  it("is not run when the rules hand every run", () => {
    handedOver([box("a", at(1, 1, 4, 4)), box("w", at(5, 1, 4, 4))], new Set(["w"]));
    expect(mostCells).not.toHaveBeenCalled();
    // A run no rule hands (no box beside it, and the layout is not stacked) is searched.
    handedOver([box("a", at(1, 1, 4, 4)), box("w", at(1, 5, 4, 4))], new Set(["w"]));
    expect(mostCells).toHaveBeenCalledTimes(1);
  });
});

describe("the hand-over stays quick", () => {
  // A whole compose of the largest built-in, Dashboard, takes about 4 ms at most on a laptop,
  // 0.3 ms of it more than with the rules alone (the PR's measured note); the hand-over itself is
  // held to a tenth of the 5 ms, so a slower CI machine does not fail it by compose's other work.
  it("hands over the largest built-in in under 0.5 ms, every set of boxes waiting", () => {
    const layout = [...BUILT_IN_LAYOUTS].sort((a, b) => b.regions.length - a.regions.length)[0];
    if (layout === undefined) throw new Error("no built-in layouts");
    const stacked = isUpright(layout);
    const time = (waiting: readonly string[], show: boolean) => {
      const started = performance.now();
      handedOver(layout.regions, new Set(waiting), stacked, () => show);
      return performance.now() - started;
    };
    const cases = subsets(layout.regions.map((r) => r.id)).flatMap((w) => [
      [w, false] as const,
      [w, true] as const,
    ]);
    for (const [w, show] of cases) time(w, show); // warm up
    // The fastest of three runs, so a pause of the test machine is not counted as the search's.
    const slowest = Math.max(
      ...cases.map(([w, show]) => Math.min(time(w, show), time(w, show), time(w, show))),
    );
    expect(slowest, `${layout.id}: ${slowest.toFixed(3)} ms`).toBeLessThan(0.5);
  });
});
