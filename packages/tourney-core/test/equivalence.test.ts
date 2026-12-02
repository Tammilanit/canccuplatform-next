// Q3 (docs/plans/tourney-core.md, Equivalence tests): finals-core v1.0.1 (test/reference), the
// compat subpaths and the general API with presets.finals, side by side on the same seeded
// random source. Any extra or missing call on the source shows up as a difference, which is
// what makes the draws identical, not merely valid.
import { at } from "./at.js";
import { describe, expect, test } from "vitest";
import * as V1 from "./reference/finals-core-v1/ladder.js";
import * as V1R from "./reference/finals-core-v1/rankings.js";
import * as V1T from "./reference/finals-core-v1/teambuilder.js";
import * as L from "../src/compat/ladder.js";
import * as R from "../src/compat/rankings.js";
import * as T from "../src/compat/teambuilder.js";
import {
  bands,
  build_teams,
  champion,
  draw,
  next,
  points,
  presets,
  rng_from_seed,
  validate_result,
  type Game,
  type Rng,
} from "../src/index.js";

const FORMATS = ["eight", "four", "fourqc", "three", "six", "nine", "twelve"] as const;
type Name = (typeof FORMATS)[number];
const SEEDS = 1000;

const shuffled = <T>(items: readonly T[], rng: Rng): T[] => {
  const a = items.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j] as T, a[i] as T];
  }
  return a;
};
const message = (fn: () => unknown): string => {
  try {
    fn();
  } catch (e) {
    return (e as Error).message;
  }
  return "no error";
};

/**
 * One season with random valid results. `as` is the format string the v1 and compat calls get
 * after the draw: the format itself, or an unknown string, which v1 reads as `eight`.
 */
function season(name: Name, seed: number, as: string = name): number {
  const format = presets.finals.formats[name];
  const r1 = rng_from_seed(seed);
  const r2 = rng_from_seed(seed);
  const r3 = rng_from_seed(seed);
  const pick = rng_from_seed(seed);
  const ids = Array.from({ length: V1.CAPACITY[name] }, (_, i) => i + 1);
  const groups = V1.drawRound1(ids, r1, name);
  expect(L.drawRound1(ids, r2, name)).toEqual(groups);
  expect(draw(format, ids, r3)).toEqual(groups);

  type M = { round: number; teams: number[]; result: number[] | null };
  const matches: M[] = [];
  const games: Game[] = [];
  const add = (round: number, gs: { group: number; teams: (number | string)[] }[]) => {
    for (const g of gs) {
      matches.push({ round, teams: g.teams as number[], result: null });
      games.push({ round, group: g.group, teams: g.teams, result: null });
    }
  };
  add(
    1,
    groups.map((teams, group) => ({ group, teams })),
  );
  const fmt = as as V1.Format;
  for (let step = 0; step < 50; step++) {
    matches.forEach((m, i) => {
      if (m.result) return;
      const advance = V1.roundsFor(fmt)[m.round]?.advance ?? 1;
      const order = shuffled(m.teams, pick).slice(0, advance);
      const tries: number[][] = [order, order.slice(1), [...order, 999]];
      if (advance > 1) tries.push([order[0] ?? 0, ...order.slice(0, -1)]);
      tries.push([...order.slice(0, -1), 999]);
      for (const o of tries) {
        const want = message(() => V1.validateResult(m, o, fmt));
        expect(message(() => L.validateResult(m, o, fmt))).toBe(want);
        if (as === name) expect(message(() => validate_result(format, at(games, i), o))).toBe(want);
      }
      const unknown = { ...m, round: 99 };
      expect(message(() => L.validateResult(unknown, order, fmt))).toBe(
        message(() => V1.validateResult(unknown, order, fmt)),
      );
      m.result = V1.validateResult(m, order, fmt);
      games[i] = { ...at(games, i), result: m.result };
    });
    const n1 = V1.nextRound(matches, r1, fmt);
    expect(L.nextRound(matches, r2, fmt)).toEqual(n1);
    expect(L.champion(matches, fmt)).toBe(V1.champion(matches, fmt));
    if (as === name) {
      const n3 = next(format, games, r3);
      expect(n3 && { round: n3.round, groups: n3.games.map((g) => g.teams) }).toEqual(n1);
      expect(champion(format, games)).toBe(V1.champion(matches, fmt));
      if (n3) add(n3.round, n3.games);
    } else if (n1) {
      add(
        n1.round,
        n1.groups.map((teams) => ({ group: 0, teams })),
      );
    }
    if (!n1) break;
  }
  const won = V1.champion(matches, fmt);
  expect(won).not.toBeNull();
  const deltas = V1R.rankingDeltas(matches, ids, fmt);
  expect(R.rankingDeltas(matches, ids, fmt)).toEqual(deltas);
  if (as === name) {
    const table = presets.finals.tables[name];
    const viaBands = Object.fromEntries(
      bands(format, games, ids).map((b) => [b.id, points(table, b.band)]),
    );
    expect(viaBands).toEqual(deltas);
  }
  return matches.length;
}

describe("Q3: v1.0.1, the compat subpaths and the general API agree", () => {
  for (const name of FORMATS) {
    test(`${name}: seeds 1..${SEEDS}`, () => {
      let played = 0;
      for (let seed = 1; seed <= SEEDS; seed++) played += season(name, seed);
      expect(played).toBeGreaterThan(SEEDS * 3);
    });
  }

  test("an unknown format string falls back as v1's does, in every compat function", () => {
    for (let seed = 1; seed <= 100; seed++) season("eight", seed, "bogus");
    expect(L.roundsFor("bogus")).toEqual(V1.roundsFor("bogus"));
    expect(L.finalRound("bogus")).toBe(V1.finalRound("bogus"));
    const ids = [1, 2, 3, 4, 5, 6, 7, 8];
    const bogus = "bogus" as V1.Format;
    expect(message(() => L.drawRound1(ids, rng_from_seed(1), bogus))).toBe(
      message(() => V1.drawRound1(ids, rng_from_seed(1), bogus)),
    );
    const partial = [{ round: 4, teams: [1, 2], result: [2] }];
    expect(R.rankingDeltas(partial, ids, bogus)).toEqual(V1R.rankingDeltas(partial, ids, bogus));
    expect(L.champion(partial, bogus)).toBe(V1.champion(partial, bogus));
  });

  test("the tables: CAPACITY, ROUNDS_*, roundsFor and finalRound", () => {
    expect(L.CAPACITY).toEqual(V1.CAPACITY);
    for (const name of FORMATS) {
      expect(L.roundsFor(name)).toEqual(V1.roundsFor(name));
      expect(L.finalRound(name)).toBe(V1.finalRound(name));
    }
    expect([
      L.ROUNDS_EIGHT,
      L.ROUNDS_FOUR,
      L.ROUNDS_FOURQC,
      L.ROUNDS_THREE,
      L.ROUNDS_SIX,
      L.ROUNDS_NINE,
      L.ROUNDS_TWELVE,
    ]).toEqual([
      V1.ROUNDS_EIGHT,
      V1.ROUNDS_FOUR,
      V1.ROUNDS_FOURQC,
      V1.ROUNDS_THREE,
      V1.ROUNDS_SIX,
      V1.ROUNDS_NINE,
      V1.ROUNDS_TWELVE,
    ]);
  });

  test("clamp from -50 to 150", () => {
    for (let n = -50; n <= 150; n++) expect(R.clamp(n)).toBe(V1R.clamp(n));
  });

  test("the team builder: 3 to 36 players, 200 seeds each", () => {
    for (const count of [3, 6, 9, 12, 18, 24, 27, 36]) {
      for (let seed = 1; seed <= 200; seed++) {
        const rnd = rng_from_seed(seed * 7919);
        // Integers in 0..100, so equal ratings (ties) come up often.
        const list = Array.from({ length: count }, (_, i) => ({
          id: i + 1,
          ranking: Math.floor(rnd() * 101),
        }));
        const want = V1T.buildTeams(list, rng_from_seed(seed));
        const shape = (ts: { players: { id: number }[]; sum: number }[]) =>
          ts.map((t) => [t.players.map((p) => p.id), t.sum]);
        expect(shape(T.buildTeams(list, rng_from_seed(seed)))).toEqual(shape(want));
        const general = build_teams(
          list.map((p) => ({ id: p.id, strength: p.ranking })),
          { size: 3, rng: rng_from_seed(seed) },
        );
        expect(general.teams.map((t) => [t.players.map((p) => p.id), t.strength])).toEqual(
          shape(want),
        );
      }
    }
  });
});
