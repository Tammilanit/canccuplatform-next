import type { Id } from "./types.js";

/** D3's chain: points, then more first places, then more played, then the recorded order. */
export type Criterion = "points" | "firsts" | "played" | "tie_break";

export interface StandingsEntry {
  points: number;
  /** 1 counts as a first place. */
  place?: number | null;
  /** Counts its points but not as played. */
  no_show?: boolean;
}

export interface StandingsRow {
  id: Id;
  entries: readonly StandingsEntry[];
}

export interface Standing {
  id: Id;
  points: number;
  firsts: number;
  played: number;
  /** 1 + the rows ahead of it, so tied rows share a rank and the next rank skips. */
  rank: number;
  tied: boolean;
}

export interface StandingsOptions {
  /** Ids in the order a tie-break game decided; unlisted ids come after and stay tied. */
  tie_break_order?: readonly Id[];
  /** `sum` of the entries' points (default), or each row's `best` entry. */
  aggregate?: "sum" | "best";
}

/** Sorted rows with `rank` and `tied`; rows tied on the whole chain keep their input order. */
export function standings(
  rows: readonly StandingsRow[],
  chain: readonly Criterion[],
  opts: StandingsOptions = {},
): Standing[] {
  const order = opts.tie_break_order ?? [];
  const totals = rows.map((row) => {
    const pts = row.entries.map((e) => e.points);
    return {
      id: row.id,
      points:
        opts.aggregate === "best"
          ? pts.length
            ? Math.max(...pts)
            : 0
          : pts.reduce((a, p) => a + p, 0),
      firsts: row.entries.filter((e) => e.place === 1).length,
      played: row.entries.filter((e) => !e.no_show).length,
      tie: order.includes(row.id) ? order.indexOf(row.id) : Infinity,
    };
  });
  type T = (typeof totals)[number];
  const compare = (a: T, b: T): number => {
    for (const c of chain) {
      const d = c === "tie_break" ? a.tie - b.tie : b[c] - a[c];
      if (d !== 0 && !Number.isNaN(d)) return d;
    }
    return 0;
  };
  const sorted = [...totals].sort(compare);
  return sorted.map((t) => ({
    id: t.id,
    points: t.points,
    firsts: t.firsts,
    played: t.played,
    rank: 1 + sorted.filter((o) => compare(o, t) < 0).length,
    tied: sorted.some((o) => o !== t && compare(o, t) === 0),
  }));
}
