// The step 7 templates, played through with random results: 2 to 8 teams, built from players
// at team sizes 1, 2, 4 and 5, byes included.
import { describe, expect, test } from "vitest";
import { at } from "./at.js";
import {
  bands,
  build_format,
  build_teams,
  champion,
  check_format,
  draw,
  next,
  rng_from_seed,
  validate_result,
  type Format,
  type Game,
  type Id,
  type Rng,
  type Template,
} from "../src/index.js";

const SIZES = [1, 2, 4, 5];
const COUNTS = [2, 3, 4, 5, 6, 7, 8];

/** Team ids made the way a session makes them: players balanced into teams of `size`. */
function teamIds(count: number, size: number, seed: number): Id[] {
  const players = Array.from({ length: count * size }, (_, i) => ({
    id: i,
    strength: (i * 37) % 101,
  }));
  return build_teams(players, { size, rng: rng_from_seed(seed) }).teams.map(
    (t) => `t${t.players.map((p) => p.id).join("-")}`,
  );
}

/** Plays a whole run; `choose` picks each game's winner (random by default). */
function run(format: Format, ids: Id[], rng: Rng, choose?: (g: Game) => Id) {
  const games: Game[] = draw(format, ids, rng).map((teams, group) => ({
    round: 1,
    group,
    teams,
    result: null,
  }));
  for (let step = 0; step < 200; step++) {
    for (const g of games) {
      if (g.result) continue;
      expect(new Set(g.teams).size).toBe(g.teams.length);
      const advance = format.rounds[g.round - 1]?.advance ?? 1;
      const first = choose ? choose(g) : at(g.teams, Math.floor(rng() * g.teams.length));
      const rest = g.teams.filter((t) => t !== first);
      g.result = validate_result(format, g, [first, ...rest].slice(0, advance));
    }
    const n = next(format, games, rng, ids);
    if (!n) break;
    for (const g of n.games)
      games.push({ round: n.round, group: g.group, teams: g.teams, result: null });
  }
  const groups = new Set(games.map((g) => `${g.round}/${g.group}`)).size;
  return { games, groups, champion: champion(format, games) };
}

const losses = (games: Game[], format: Format) => {
  const count = new Map<Id, number>();
  // A series loss counts once per group, a single game's loss once per game.
  const seen = new Set<string>();
  for (const g of games) {
    const series = format.rounds[g.round - 1]?.series;
    const key = `${g.round}/${g.group}`;
    if (series && seen.has(key)) continue;
    const decided = games.filter((x) => x.round === g.round && x.group === g.group);
    const wins = new Map<Id, number>();
    for (const x of decided)
      wins.set(x.result?.[0] ?? "", (wins.get(x.result?.[0] ?? "") ?? 0) + 1);
    const winner = series ? [...wins].find(([, w]) => w >= series.first_to)?.[0] : g.result?.[0];
    seen.add(key);
    for (const t of g.teams) if (t !== winner) count.set(t, (count.get(t) ?? 0) + 1);
  }
  return count;
};

describe("single elimination", () => {
  for (const size of SIZES) {
    for (const n of COUNTS) {
      test(`${n} teams of ${size}`, () => {
        const ids = teamIds(n, size, n);
        const plain = build_format({ kind: "single_elimination" }, n);
        expect(() => {
          check_format(plain);
        }).not.toThrow();
        const r = run(plain, ids, rng_from_seed(n * 10 + size));
        expect(r.groups).toBe(n - 1);
        expect(r.champion).not.toBeNull();
        const lost = losses(r.games, plain);
        expect(ids.filter((t) => t !== r.champion).every((t) => lost.get(t) === 1)).toBe(true);
        // A bye: the top seed waits while the others play round 1.
        const round1 = new Set(r.games.filter((g) => g.round === 1).flatMap((g) => g.teams));
        const byes = { 2: 0, 3: 1, 4: 0, 5: 1, 6: 2, 7: 1, 8: 0 }[n];
        expect(n - round1.size).toBe(byes);
        expect(round1.has(ids[0] as Id)).toBe(byes === 0);
      });
    }
  }

  test("seeding: 1 meets 8 and 4 meets 5 first; the top two can only meet in the final", () => {
    const f = build_format({ kind: "single_elimination" }, 8);
    expect(draw(f, [1, 2, 3, 4, 5, 6, 7, 8], rng_from_seed(1))).toEqual([
      [1, 8],
      [4, 5],
      [2, 7],
      [3, 6],
    ]);
    const top = run(f, [1, 2, 3, 4, 5, 6, 7, 8], rng_from_seed(1), (g) =>
      Math.min(...(g.teams as number[])),
    );
    expect(top.games.at(-1)?.teams).toEqual([1, 2]);
  });

  test("best of N per round and for the final, a third-place match before the final", () => {
    const f = build_format(
      { kind: "single_elimination", best_of: 3, final_best_of: 5, third_place: true },
      6,
    );
    const last = f.rounds.at(-1);
    expect(f.rounds[0]?.series).toEqual({ first_to: 2, max_games: 3 });
    expect(last?.series).toEqual({ first_to: 3, max_games: 5 });
    expect(last?.groups?.length).toBe(1);
    expect(f.rounds.at(-2)?.name).toBe("Third place");
    expect(f.rounds.at(-2)?.series).toEqual({ first_to: 2, max_games: 3 });
    const r = run(f, [1, 2, 3, 4, 5, 6], rng_from_seed(4));
    expect(r.groups).toBe(6);
    const b = new Map(bands(f, r.games, [1, 2, 3, 4, 5, 6]).map((x) => [x.id, x.band]));
    expect([...b.values()].sort()).toEqual([1, 2, 3, 4, null, null]);
    expect(b.get(r.champion as Id)).toBe(1);
  });

  test("best of 1 is a single game: no series", () => {
    expect(build_format({ kind: "single_elimination" }, 4).rounds.every((r) => !r.series)).toBe(
      true,
    );
  });

  test("bad templates are refused", () => {
    expect(() => build_format({ kind: "single_elimination", best_of: 2 }, 4)).toThrow();
    expect(() => build_format({ kind: "single_elimination" }, 1)).toThrow();
  });
});

describe("double elimination", () => {
  for (const size of SIZES) {
    // Two teams are refused: they make no losers' bracket.
    for (const n of COUNTS.filter((c) => c >= 3)) {
      test(`${n} teams of ${size}`, () => {
        const ids = teamIds(n, size, n + 100);
        const f = build_format({ kind: "double_elimination" }, n);
        expect(() => {
          check_format(f);
        }).not.toThrow();
        const r = run(f, ids, rng_from_seed(n * 10 + size));
        expect(r.champion).not.toBeNull();
        expect(r.groups).toBe(2 * n - 2);
        const lost = losses(r.games, f);
        // Everyone but the two finalists is out after two losses.
        const finalists = r.games
          .filter((g) => g.round === f.rounds.length)
          .flatMap((g) => g.teams);
        for (const t of ids) {
          if (!finalists.includes(t)) expect(lost.get(t)).toBe(2);
        }
      });
    }
  }

  test("four teams: three rounds, then the final (the preview's numbers)", () => {
    const f = build_format({ kind: "double_elimination" }, 4);
    expect(f.rounds.length).toBe(4);
    expect(f.rounds.reduce((a, r) => a + (r.groups?.length ?? 0), 0)).toBe(6);
  });

  const lbWins = (f: Format) => (g: Game) => {
    // The losers-bracket side is the second team of the final; it wins every game it plays
    // from round 2 on, the first-round winners win the rest.
    const last = f.rounds.length;
    return g.round >= last - (f.rounds.at(-1)?.reset ? 1 : 0)
      ? (g.teams[1] as Id)
      : (g.teams[0] as Id);
  };

  test("the losers-bracket winner can still win; no reset final by default", () => {
    const f = build_format({ kind: "double_elimination" }, 6);
    expect(f.rounds.some((r) => r.reset)).toBe(false);
    const r = run(f, [1, 2, 3, 4, 5, 6], rng_from_seed(2), lbWins(f));
    const final = r.games.at(-1);
    expect(r.champion).toBe(final?.teams[1]);
    expect(losses(r.games, f).get(r.champion as Id)).toBe(1);
  });

  test("with the reset setting, a second final follows the losers-bracket side's win", () => {
    const f = build_format({ kind: "double_elimination", reset: true, final_best_of: 3 }, 5);
    expect(f.rounds.at(-1)?.reset).toBe(true);
    const r = run(f, [1, 2, 3, 4, 5], rng_from_seed(5), lbWins(f));
    expect(r.games.some((g) => g.round === f.rounds.length)).toBe(true);
    expect(r.groups).toBe(2 * 5 - 1);
    const noReset = run(f, [1, 2, 3, 4, 5], rng_from_seed(5), (g) => g.teams[0] as Id);
    expect(noReset.games.some((g) => g.round === f.rounds.length)).toBe(false);
    expect(noReset.champion).toBe(1);
  });

  test("bands: champion, the other finalist, the losers-bracket final's loser", () => {
    const f = build_format({ kind: "double_elimination" }, 4);
    const r = run(f, [1, 2, 3, 4], rng_from_seed(8));
    const b = bands(f, r.games, [1, 2, 3, 4]).map((x) => x.band);
    expect([...b].sort()).toEqual([1, 2, 3, null]);
  });
});

describe("one heat", () => {
  for (const size of SIZES) {
    for (const n of COUNTS.filter((c) => c >= 3)) {
      test(`${n} teams of ${size}, best of 1 records the whole order`, () => {
        const ids = teamIds(n, size, n + 200);
        const f = build_format({ kind: "heat" }, n);
        expect(f.rounds.length).toBe(1);
        expect(f.teams_per_match).toEqual({ min: n, max: n });
        const [group] = draw(f, ids, rng_from_seed(1));
        expect(group).toEqual(ids);
        const order = [...ids].reverse();
        const game: Game = { round: 1, group: 0, teams: ids, result: order };
        expect(validate_result(f, game, order)).toEqual(order);
        expect(next(f, [game], rng_from_seed(1), ids)).toBeNull();
        expect(champion(f, [game])).toBe(order[0]);
        const b = bands(f, [game], ids);
        expect(b.find((x) => x.id === order[1])?.band).toBe(2);
        expect(b.find((x) => x.id === order[n - 1])?.band).toBe(n);
      });
    }
  }

  test("best of 3: the same heat until one team has two wins", () => {
    const f = build_format({ kind: "heat", best_of: 3 }, 4);
    expect(f.rounds[0]?.series).toEqual({ first_to: 2, max_games: 5 });
    const r = run(f, [1, 2, 3, 4], rng_from_seed(6));
    expect(r.champion).not.toBeNull();
    expect(r.games.filter((g) => g.result?.[0] === r.champion).length).toBe(2);
  });

  test("needs 3 teams or more", () => {
    expect(() => build_format({ kind: "heat" }, 2)).toThrow();
  });
});

describe("the preset template", () => {
  test("gives THE FINALS' format for its capacity", () => {
    const t: Template = { kind: "preset", preset: "finals", format: "six" };
    expect(build_format(t, 6).rounds[0]?.name).toBe("Opening Quick Cash");
    expect(() => build_format(t, 7)).toThrow();
  });
});
