import { shuffle } from "./rng.js";
import type { Id, Rng } from "./types.js";

export interface Formed<P> {
  teams: P[][];
  sums: number[];
  /** The keep-apart pairs that share a team; empty when every pair is apart. */
  together: [Id, Id][];
}

/** Nodes the exact keep-apart search may visit before it gives up and says no split was found. */
const SEARCH_BUDGET = 200_000;

const spread = (sums: readonly number[]) => Math.max(...sums) - Math.min(...sums);
const sumSq = (sums: readonly number[]) => sums.reduce((a, s) => a + s * s, 0);

interface Ctx<P> {
  size: number;
  strength: (p: P) => number;
  idOf: (p: P) => Id;
  apart: Map<Id, Set<Id>>;
}

const clashes = <P>(team: readonly P[], ctx: Ctx<P>): number => {
  let n = 0;
  for (let i = 0; i < team.length; i++) {
    const kept = ctx.apart.get(ctx.idOf(team[i] as P));
    if (!kept) continue;
    for (let j = i + 1; j < team.length; j++) if (kept.has(ctx.idOf(team[j] as P))) n++;
  }
  return n;
};

/**
 * Swaps players between teams while that keeps fewer pairs together, or as many and makes the
 * two sums more even. Without keep-apart pairs this is finals-core v1's loop, swap for swap.
 */
function improve<P>(teams: P[][], sums: number[], ctx: Ctx<P>): void {
  const { size, strength } = ctx;
  const watch = ctx.apart.size > 0;
  let improved = true;
  while (improved) {
    improved = false;
    for (let a = 0; a < teams.length; a++) {
      for (let b = a + 1; b < teams.length; b++) {
        const ta = teams[a] as P[];
        const tb = teams[b] as P[];
        for (let i = 0; i < size; i++) {
          for (let j = 0; j < size; j++) {
            const pa = ta[i] as P;
            const pb = tb[j] as P;
            const d = strength(pb) - strength(pa);
            let dv = 0;
            if (watch) {
              const before = clashes(ta, ctx) + clashes(tb, ctx);
              ta[i] = pb;
              tb[j] = pa;
              dv = clashes(ta, ctx) + clashes(tb, ctx) - before;
              ta[i] = pa;
              tb[j] = pb;
            }
            const sa = sums[a] as number;
            const sb = sums[b] as number;
            const even = d !== 0 && sumSq([sa + d, sb - d]) < sumSq([sa, sb]);
            if (dv < 0 || (dv === 0 && even)) {
              ta[i] = pb;
              tb[j] = pa;
              sums[a] = sa + d;
              sums[b] = sb - d;
              improved = true;
            }
          }
        }
      }
    }
  }
}

/**
 * Some split into teams that keeps every pair apart, or null when none exists (or the search
 * ran out of budget). Backtracking, the most constrained player first; an empty team is tried
 * once, since empty teams are interchangeable.
 */
function apartSplit<P>(players: readonly P[], ctx: Ctx<P>): P[][] | null {
  const degree = (p: P) => ctx.apart.get(ctx.idOf(p))?.size ?? 0;
  const order = [...players].sort((x, y) => degree(y) - degree(x));
  const teams: P[][] = Array.from({ length: players.length / ctx.size }, () => []);
  let budget = SEARCH_BUDGET;
  const place = (k: number): boolean => {
    if (k === order.length) return true;
    if (--budget < 0) return false;
    const p = order[k] as P;
    const kept = ctx.apart.get(ctx.idOf(p));
    let triedEmpty = false;
    for (const team of teams) {
      if (team.length === ctx.size) continue;
      if (team.length === 0) {
        if (triedEmpty) continue;
        triedEmpty = true;
      }
      if (kept && team.some((q) => kept.has(ctx.idOf(q)))) continue;
      team.push(p);
      if (place(k + 1)) return true;
      team.pop();
    }
    return false;
  };
  return place(0) ? teams : null;
}

/** The engine behind build_teams and the compat buildTeams, which read strength differently. */
export function form<P>(
  players: readonly P[],
  opts: {
    size: number;
    rng: Rng;
    tries: number;
    strength: (p: P) => number;
    idOf: (p: P) => Id;
    apart: readonly (readonly [Id, Id])[];
  },
): Formed<P> {
  const { size, rng, tries } = opts;
  if (!Number.isInteger(size) || size < 1 || players.length % size !== 0) {
    throw new RangeError(`${players.length} players do not make whole teams of ${size}`);
  }
  const apart = new Map<Id, Set<Id>>();
  for (const [x, y] of opts.apart) {
    // A player cannot be kept apart from themselves; such a pair would always count as together.
    if (x === y) throw new RangeError(`A keep-apart pair names ${String(x)} twice`);
    apart.set(x, (apart.get(x) ?? new Set()).add(y));
    apart.set(y, (apart.get(y) ?? new Set()).add(x));
  }
  const ctx: Ctx<P> = { size, strength: opts.strength, idOf: opts.idOf, apart };
  const sumsOf = (teams: P[][]) => teams.map((t) => t.reduce((a, p) => a + ctx.strength(p), 0));
  const together = (teams: P[][]): [Id, Id][] =>
    opts.apart
      .filter(([x, y]) =>
        teams.some((t) => t.some((p) => ctx.idOf(p) === x) && t.some((p) => ctx.idOf(p) === y)),
      )
      .map(([x, y]) => [x, y]);
  if (players.length === 0) return { teams: [], sums: [], together: [] };

  let best: { teams: P[][]; sums: number[]; key: number[] } | null = null;
  for (let i = 0; i < tries; i++) {
    const mixed = shuffle(players, rng);
    const teams: P[][] = [];
    for (let k = 0; k < mixed.length; k += size) teams.push(mixed.slice(k, k + size));
    const sums = sumsOf(teams);
    improve(teams, sums, ctx);
    const key = [teams.reduce((a, t) => a + clashes(t, ctx), 0), spread(sums), sumSq(sums)];
    const better = (k: number[], b: number[]) => {
      for (let n = 0; n < k.length; n++)
        if (k[n] !== b[n]) return (k[n] as number) < (b[n] as number);
      return false;
    };
    if (!best || better(key, best.key)) best = { teams, sums, key };
  }
  if (!best) throw new RangeError("tries must be 1 or more");
  if ((best.key[0] ?? 0) > 0) {
    // The random starts left a pair together; look for a split that keeps them all apart.
    const split = apartSplit(players, ctx);
    if (split) {
      const sums = sumsOf(split);
      improve(split, sums, ctx);
      return { teams: split, sums, together: [] };
    }
  }
  return { teams: best.teams, sums: best.sums, together: together(best.teams) };
}

/**
 * Teams of `size` with the most even total strength: the best of `tries` random starts, each
 * improved by swaps. A keep-apart pair is never in one team when some split keeps it apart;
 * `together` lists the pairs that had to share one. Extra fields of each player are kept.
 * RangeError unless the count is a multiple of `size`: placing the leftovers is the caller's.
 */
export function build_teams<P extends { id: Id; strength: number }>(
  players: readonly P[],
  opts: { size: number; rng: Rng; tries?: number; apart?: readonly (readonly [Id, Id])[] },
): { teams: { players: P[]; strength: number }[]; together: [Id, Id][] } {
  const formed = form(players, {
    size: opts.size,
    rng: opts.rng,
    tries: opts.tries ?? 20,
    strength: (p) => p.strength,
    idOf: (p) => p.id,
    apart: opts.apart ?? [],
  });
  return {
    teams: formed.teams.map((t, i) => ({ players: t, strength: formed.sums[i] ?? 0 })),
    together: formed.together,
  };
}
