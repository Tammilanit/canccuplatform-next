// The whole-layout hand-over's bound (#1177): the search stops at SEARCH_LIMIT states and the
// rules' own choice stands, so no zone stalls compose (a built-in composes in under 5 ms).
import { describe, expect, it } from "vitest";
import { mostCells, SEARCH_LIMIT } from "../src/compose/hand-over-search.js";
import type { Offer } from "../src/compose/hand-over-search.js";
import { BUILT_IN_LAYOUTS } from "../src/compose/layouts.js";
import type { LayoutRegion } from "../src/compose/layouts.js";
import { handedOver, isUpright } from "../src/compose/waiting.js";
import { at, box, overlapping } from "./waiting-kit.js";
import { covers, subsets } from "./waiting-props-kit.js";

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
