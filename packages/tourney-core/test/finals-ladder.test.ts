// Q2 (docs/plans/tourney-core.md, Equivalence tests): finals-core v1.0.1's ladder tests, the
// same flows and assertions, run through the general API with presets.finals.
import { at } from "./at.js";
import { describe, expect, test } from "vitest";
import {
  champion,
  draw,
  next,
  presets,
  rng_from_seed,
  validate_result,
  type Format,
  type Game,
  type Id,
} from "../src/index.js";

const F = presets.finals.formats;
const ids = [1, 2, 3, 4, 5, 6, 7, 8];
const rng = rng_from_seed(7);
const num = (a: readonly Id[]) => [...a].map(Number).sort((x, y) => x - y);

type G = { round: number; group: number; teams: Id[]; result: Id[] | null };
const game = (round: number, group: number, teams: Id[], result: Id[] | null = null): G => ({
  round,
  group,
  teams,
  result,
});
/** next() as v1's `{round, groups}`, so the assertions read as v1's. */
const groupsOf = (format: Format, games: readonly Game[]) => {
  const n = next(format, games, rng);
  return n && { round: n.round, groups: n.games.map((g) => g.teams) };
};
const g0 = (x: Id[][] | undefined, i = 0): Id[] => x?.[i] ?? [];

describe("THE FINALS through the general API", () => {
  test("draw splits 8 teams into two unique groups of 4", () => {
    const g = draw(F.eight, ids, rng);
    expect(g.map((x) => x.length)).toEqual([4, 4]);
    expect(num(g.flat())).toEqual(ids);
    expect(() => draw(F.eight, [1, 2, 3], rng)).toThrow("Exactly 8 teams are required");
  });

  test("validate_result checks counts, duplicates, membership", () => {
    const m = game(3, 0, [1, 2, 3, 4]);
    expect(validate_result(F.eight, m, [2, 1])).toEqual([2, 1]);
    expect(() => validate_result(F.eight, m, [1])).toThrow("Expected 2 placement(s) for Semifinal");
    expect(() => validate_result(F.eight, m, [1, 1])).toThrow("Duplicate teams in result");
    expect(() => validate_result(F.eight, m, [1, 9])).toThrow("Team does not belong to this match");
    expect(() => validate_result(F.eight, game(1, 0, [1, 2, 3, 4]), [1, 2])).toThrow();
    expect(() => validate_result(F.eight, game(9, 0, [1, 2]), [1])).toThrow("Unknown round");
  });

  test("full eight-team flow", () => {
    const [a = [], b = []] = draw(F.eight, ids, rng);
    const games: G[] = [game(1, 0, a), game(1, 1, b)];
    expect(next(F.eight, games, rng)).toBeNull();
    at(games, 0).result = [at(a, 0)];
    expect(next(F.eight, games, rng)).toBeNull();
    at(games, 1).result = [at(b, 1)];

    const r2 = groupsOf(F.eight, games);
    expect(r2?.round).toBe(2);
    expect(r2?.groups.map((x) => x.length)).toEqual([3, 3]);
    const losers = [...a.slice(1), ...b.filter((t) => t !== b[1])];
    expect(num(r2?.groups.flat() ?? [])).toEqual(num(losers));
    r2?.groups.forEach((g, i) => games.push(game(2, i, g)));
    at(games, 2).result = [at(at(games, 2).teams, 0)];
    at(games, 3).result = [at(at(games, 3).teams, 2)];

    const r3 = groupsOf(F.eight, games);
    expect(r3?.round).toBe(3);
    const semi = g0(r3?.groups);
    expect(semi.length).toBe(4);
    expect(num(semi)).toEqual(
      num([at(a, 0), at(b, 1), at(at(games, 2).result ?? [], 0), at(at(games, 3).result ?? [], 0)]),
    );
    games.push(game(3, 0, semi, [at(semi, 3), at(semi, 1)]));

    const r4 = groupsOf(F.eight, games);
    expect(r4).toEqual({ round: 4, groups: [[semi[3], semi[1]]] });
    const [f1 = 0, f2 = 0] = g0(r4?.groups);
    games.push(game(4, 0, [f1, f2], [f2]));
    expect(champion(F.eight, games)).toBeNull();
    expect(groupsOf(F.eight, games)).toEqual({ round: 4, groups: [[f1, f2]] });
    games.push(game(4, 0, [f1, f2], [f1]));
    expect(groupsOf(F.eight, games)).toEqual({ round: 4, groups: [[f1, f2]] });
    games.push(game(4, 0, [f1, f2], [f2]));
    expect(next(F.eight, games, rng)).toBeNull();
    expect(champion(F.eight, games)).toBe(f2);
  });

  test("four: cashout winner to a best-of-three final, quick cash series until two wins", () => {
    const [g = []] = draw(F.four, [1, 2, 3, 4], rng);
    expect(g.length).toBe(4);
    expect(() => draw(F.four, ids, rng)).toThrow();
    const games: G[] = [game(1, 0, g)];
    expect(next(F.four, games, rng)).toBeNull();
    at(games, 0).result = [at(g, 0)];
    expect(groupsOf(F.four, games)).toEqual({ round: 2, groups: [g.slice(1)] });
    const [a = 0, b = 0, c = 0] = g.slice(1);
    const play = (winner: Id) => {
      games.push(game(2, 0, g.slice(1), [winner]));
      return groupsOf(F.four, games);
    };
    expect(play(a)?.round).toBe(2);
    expect(play(b)?.round).toBe(2);
    expect(play(c)?.round).toBe(2);
    const fin = play(b);
    expect(fin).toEqual({ round: 3, groups: [[g[0], b]] });
    const pair = g0(fin?.groups);
    games.push(game(3, 0, pair, [at(g, 0)]));
    expect(groupsOf(F.four, games)?.round).toBe(3);
    expect(champion(F.four, games)).toBeNull();
    games.push(game(3, 0, pair, [b]));
    expect(champion(F.four, games)).toBeNull();
    games.push(game(3, 0, pair, [b]));
    expect(next(F.four, games, rng)).toBeNull();
    expect(champion(F.four, games)).toBe(b);
    const sweep = [game(3, 0, pair, [at(g, 0)]), game(3, 0, pair, [at(g, 0)])];
    expect(next(F.four, sweep, rng)).toBeNull();
    expect(champion(F.four, sweep)).toBe(g[0]);
    expect(() => validate_result(F.four, game(3, 0, [1, 2]), [1, 2])).toThrow();
  });

  test("fourqc: one quick cash, its winner joins the cashout winner in the final", () => {
    const [g = []] = draw(F.fourqc, [1, 2, 3, 4], rng);
    const games: G[] = [game(1, 0, g, [at(g, 0)])];
    expect(groupsOf(F.fourqc, games)).toEqual({ round: 2, groups: [g.slice(1)] });
    games.push(game(2, 0, g.slice(1), [at(g, 2)]));
    const fin = groupsOf(F.fourqc, games);
    expect(fin).toEqual({ round: 3, groups: [[g[0], g[2]]] });
    games.push(game(3, 0, g0(fin?.groups), [at(g, 2)]));
    expect(groupsOf(F.fourqc, games)?.round).toBe(3);
    games.push(game(3, 0, g0(fin?.groups), [at(g, 2)]));
    expect(next(F.fourqc, games, rng)).toBeNull();
    expect(champion(F.fourqc, games)).toBe(g[2]);
    expect(() => validate_result(F.fourqc, game(2, 0, g.slice(1)), [at(g, 1), at(g, 2)])).toThrow();
  });

  test("three: quick cash, a head2head of the losers, best-of-three final", () => {
    const [g = []] = draw(F.three, [1, 2, 3], rng);
    expect(g.length).toBe(3);
    expect(() => draw(F.three, [1, 2, 3, 4], rng)).toThrow();
    const games: G[] = [game(1, 0, g)];
    expect(next(F.three, games, rng)).toBeNull();
    at(games, 0).result = [at(g, 1)];
    const h2h = groupsOf(F.three, games);
    expect(h2h).toEqual({ round: 2, groups: [[g[0], g[2]]] });
    games.push(game(2, 0, g0(h2h?.groups), [at(g, 2)]));
    const fin = groupsOf(F.three, games);
    expect(fin).toEqual({ round: 3, groups: [[g[1], g[2]]] });
    const pair = g0(fin?.groups);
    games.push(game(3, 0, pair, [at(g, 2)]));
    games.push(game(3, 0, pair, [at(g, 1)]));
    expect(groupsOf(F.three, games)?.round).toBe(3);
    expect(champion(F.three, games)).toBeNull();
    games.push(game(3, 0, pair, [at(g, 1)]));
    expect(next(F.three, games, rng)).toBeNull();
    expect(champion(F.three, games)).toBe(g[1]);
    expect(() =>
      validate_result(F.three, game(2, 0, [at(g, 0), at(g, 2)]), [at(g, 0), at(g, 2)]),
    ).toThrow();
  });

  test("six: two opening quick cashes, losers cashout, semifinal, best-of-three final", () => {
    const six = [1, 2, 3, 4, 5, 6];
    const groups = draw(F.six, six, rng);
    expect(groups.map((g) => g.length)).toEqual([3, 3]);
    expect(num(groups.flat())).toEqual(six);
    expect(() => draw(F.six, ids, rng)).toThrow();
    expect(F.six.rounds[0]).toMatchObject({ name: "Opening Quick Cash", mode: "quickcash" });
    expect(() => validate_result(F.six, game(2, 0, [1, 2, 3, 4]), [1])).toThrow();
    const [x = [], y = []] = groups;
    const games: G[] = [game(1, 0, x, [at(x, 0)]), game(1, 1, y, [at(y, 1)])];
    const losers = [...x.slice(1), at(y, 0), at(y, 2)];
    expect(groupsOf(F.six, games)).toEqual({ round: 2, groups: [losers] });
    games.push(game(2, 0, losers, [at(losers, 1), at(losers, 3)]));
    const semi = groupsOf(F.six, games);
    expect(semi).toEqual({ round: 3, groups: [[x[0], y[1], losers[1], losers[3]]] });
    const s = g0(semi?.groups);
    games.push(game(3, 0, s, [at(s, 3), at(s, 0)]));
    const final = groupsOf(F.six, games);
    expect(final).toEqual({ round: 4, groups: [[s[3], s[0]]] });
    games.push(game(4, 0, [at(s, 3), at(s, 0)], [at(s, 0)]));
    games.push(game(4, 0, [at(s, 3), at(s, 0)], [at(s, 3)]));
    expect(groupsOf(F.six, games)).toEqual(final);
    games.push(game(4, 0, [at(s, 3), at(s, 0)], [at(s, 3)]));
    expect(next(F.six, games, rng)).toBeNull();
    expect(champion(F.six, games)).toBe(s[3]);
  });

  test("nine: quick cashes, second chance, two cashouts, semifinal, final", () => {
    const nine = [1, 2, 3, 4, 5, 6, 7, 8, 9];
    expect(() => draw(F.nine, ids, rng)).toThrow();
    const g = draw(F.nine, nine, rng);
    expect(g.map((x) => x.length)).toEqual([3, 3, 3]);
    expect(F.nine.rounds[0]?.advance).toBe(2);
    expect(F.nine.rounds.length).toBe(5);
    const games: G[] = g.map((teams, i) => game(1, i, teams, teams.slice(0, 2)));
    const second = groupsOf(F.nine, games);
    expect(second).toEqual({ round: 2, groups: [g.map((x) => x[2])] });
    const sc = g0(second?.groups);
    games.push(game(2, 0, sc, sc.slice(0, 2)));
    const cash = groupsOf(F.nine, games);
    expect(cash?.groups.map((x) => x.length)).toEqual([4, 4]);
    expect(new Set(cash?.groups.flat()).size).toBe(8);
    cash?.groups.forEach((teams, i) => games.push(game(3, i, teams, teams.slice(0, 2))));
    const semi = groupsOf(F.nine, games);
    expect(g0(semi?.groups)).toEqual(cash?.groups.flatMap((x) => x.slice(0, 2)));
    const s = g0(semi?.groups);
    games.push(game(4, 0, s, s.slice(0, 2)));
    const final = groupsOf(F.nine, games);
    expect(final).toEqual({ round: 5, groups: [s.slice(0, 2)] });
    const [w = 0, o = 0] = s;
    games.push(game(5, 0, [w, o], [w]), game(5, 0, [w, o], [o]));
    expect(groupsOf(F.nine, games)).toEqual(final);
    games.push(game(5, 0, [w, o], [w]));
    expect(next(F.nine, games, rng)).toBeNull();
    expect(champion(F.nine, games)).toBe(w);
  });

  test("twelve: six rounds, three placements in round 3", () => {
    const twelve = Array.from({ length: 12 }, (_, i) => i + 1);
    const groups = draw(F.twelve, twelve, rng);
    expect(groups.map((g) => g.length)).toEqual([4, 4, 4]);
    expect(F.twelve.rounds.length).toBe(6);
    const games: G[] = groups.map((teams, i) => game(1, i, teams));
    const finish = (round: number, take: number) => {
      games.filter((m) => m.round === round).forEach((m) => (m.result = m.teams.slice(0, take)));
    };
    const advance = (round: number) => {
      const n = groupsOf(F.twelve, games);
      expect(n?.round).toBe(round);
      n?.groups.forEach((teams, i) => games.push(game(round, i, teams)));
      return n?.groups ?? [];
    };
    expect(next(F.twelve, games, rng)).toBeNull();
    finish(1, 2);
    expect(advance(2).map((g) => g.length)).toEqual([3, 3]);
    finish(2, 1);
    expect(new Set(advance(3).flat()).size).toBe(8);
    finish(3, 3);
    const r4 = advance(4);
    const r3m = games.filter((m) => m.round === 3);
    expect(num(r4[0] ?? [])).toEqual(num(r3m.flatMap((m) => m.result?.slice(1) ?? [])));
    finish(4, 2);
    const r5 = advance(5);
    const r4m = games.find((m) => m.round === 4);
    expect(num(r5[0] ?? [])).toEqual(
      num([...r3m.map((m) => m.result?.[0] ?? 0), ...(r4m?.result ?? [])]),
    );
    finish(5, 2);
    const r6 = advance(6);
    expect(r6[0]).toEqual(games.find((m) => m.round === 5)?.result);
    const [a = 0] = r6[0] ?? [];
    at(
      games.filter((m) => m.round === 6),
      0,
    ).result = [a];
    expect(champion(F.twelve, games)).toBeNull();
    advance(6);
    at(
      games.filter((m) => m.round === 6),
      1,
    ).result = [a];
    expect(champion(F.twelve, games)).toBe(a);
    expect(next(F.twelve, games, rng)).toBeNull();
    const m = game(3, 0, [1, 2, 3, 4]);
    expect(validate_result(F.twelve, m, [3, 1, 2])).toEqual([3, 1, 2]);
    expect(() => validate_result(F.twelve, m, [3, 1])).toThrow();
  });
});
