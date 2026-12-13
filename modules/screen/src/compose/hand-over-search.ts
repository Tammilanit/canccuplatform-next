/**
 * The whole-layout choice of the hand-over (#1177): of every way the waiting runs can be handed
 * to the boxes that may take them, the one that draws the most cells. Run by run, a greedy choice
 * left cells blank that another choice drew (#1173): the box a run went to no longer matched the
 * next run, or a run waited for a box that grew the other way. The rules (waiting.ts) say which
 * hand-overs are legal and rank them; this search only counts cells.
 */
import type { Area } from "./layouts.js";

/**
 * The most states the search visits. The built-ins have at most 8 boxes and visit at most 28
 * states; zones tiled at random visit at most about 130 with 12 boxes and 720 with 16, a few
 * milliseconds. A theme may have up to 32 boxes (theme.schema.json), which could visit tens of
 * thousands, so past the limit the rules' own choice stands and compose never stalls
 * (compose-hand-over-search.test.ts).
 */
export const SEARCH_LIMIT = 1_000;

/** A legal hand-over of `run` to `taker`, ranked: the lower first among equal cells. */
export interface Offer {
  taker: number;
  run: number;
  rank: number;
}

export interface Choice {
  /** Per run, the index of the taker it goes to, or -1 for the background. */
  by: readonly number[];
  cells: number;
  /** The states visited, at most SEARCH_LIMIT. */
  states: number;
}

const cells = (a: Area): number => a.columns * a.rows;

/** The two areas as one; a taker matching the run's whole side makes it exactly their cells. */
export function joined(a: Area, b: Area): Area {
  const column = Math.min(a.column, b.column);
  const row = Math.min(a.row, b.row);
  return {
    column,
    row,
    columns: Math.max(a.column + a.columns, b.column + b.columns) - column,
    rows: Math.max(a.row + a.rows, b.row + b.rows) - row,
  };
}

/**
 * The hand-over that gives the runs' most cells to the takers, or undefined past SEARCH_LIMIT.
 * `offers` lists the legal hand-overs on the takers' areas as grown so far; the search tries them
 * by rank, then the bigger run, then the bigger taker, then by index, and keeps the first of
 * equal ones, so with takers and runs given in an order neither the regions' order nor a mirror
 * changes (by id), neither changes the choice. A state is the runs' takers so far: they decide
 * every area, so each state is searched once.
 */
export function mostCells(
  takers: readonly Area[],
  runs: readonly Area[],
  offers: (areas: readonly Area[], left: readonly number[]) => Offer[],
): Choice | undefined {
  const seen = new Map<string, { cells: number; by: readonly number[] }>();
  let states = 0;
  const search = (by: readonly number[], areas: readonly Area[]) => {
    const key = by.join();
    const known = seen.get(key);
    if (known !== undefined) return known;
    if (++states > SEARCH_LIMIT) return undefined;
    const left = runs.flatMap((_, i) => (by[i] === -1 ? [i] : []));
    // No hand-over draws more than every run left: one that does ends the search here.
    const most = left.reduce((sum, i) => sum + cells(runs[i] as Area), 0);
    let best: { cells: number; by: readonly number[] } = { cells: 0, by };
    const order = (o: Offer) =>
      [
        o.rank,
        -cells(runs[o.run] as Area),
        -cells(areas[o.taker] as Area),
        o.run,
        o.taker,
      ] as const;
    const tried = offers(areas, left).sort((a, b) => {
      const [x, y] = [order(a), order(b)];
      return x.reduce((d, v, i) => d || v - (y[i] as number), 0);
    });
    for (const o of tried) {
      const run = runs[o.run] as Area;
      const next = search(
        by.map((t, i) => (i === o.run ? o.taker : t)),
        areas.map((a, i) => (i === o.taker ? joined(a, run) : a)),
      );
      if (next === undefined) return undefined;
      if (cells(run) + next.cells > best.cells) best = { cells: cells(run) + next.cells, by: next.by }; // prettier-ignore
      if (best.cells === most) break;
    }
    seen.set(key, best);
    return best;
  };
  const best = search(
    runs.map(() => -1),
    takers,
  );
  return best === undefined ? undefined : { ...best, states };
}
