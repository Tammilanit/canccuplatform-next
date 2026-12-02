// Q5 (docs/plans/tourney-core.md): the four/fourqc fix (E13) and the bounded no-repeat shuffle.
import { describe, expect, test } from "vitest";
import * as L from "../src/compat/ladder.js";
import { next, presets, type Game } from "../src/index.js";

const { format_for_teams } = presets.finals;

describe("format_for_teams (E13)", () => {
  for (const [label, pick] of [
    ["presets.finals", format_for_teams],
    ["compat ladder", L.formatForTeams],
  ] as const) {
    test(`${label}: keeps fourqc, never guesses it`, () => {
      expect(pick(4, "fourqc")).toBe("fourqc");
      expect(pick(4, "eight")).toBe("four");
      expect(pick(4)).toBe("four");
      expect(pick(5)).toBeNull();
      for (const [name, capacity] of Object.entries(L.CAPACITY)) {
        expect(pick(capacity, name)).toBe(name);
      }
      for (const capacity of [3, 6, 8, 9, 12]) {
        expect(L.CAPACITY[pick(capacity) as keyof typeof L.CAPACITY]).toBe(capacity);
      }
    });
  }
});

describe("shuffle_no_repeat is bounded", () => {
  // A source that leaves every shuffle unchanged: each try repeats a round 1 losers group, so
  // v1.0.1 would loop for ever.
  const counted = () => {
    const source = Object.assign(() => (source.calls++, 0.9999), { calls: 0 });
    return source;
  };
  const games: Game[] = [
    { round: 1, group: 0, teams: [1, 2, 3, 4], result: [1] },
    { round: 1, group: 1, teams: [5, 6, 7, 8], result: [5] },
  ];
  const losers = [
    [2, 3, 4],
    [6, 7, 8],
  ];

  test("ends after 1,000 tries with valid groups that repeat no losers group", () => {
    const rng = counted();
    const n = next(presets.finals.formats.eight, games, rng);
    const groups = n?.games.map((g) => g.teams) ?? [];
    expect(n?.round).toBe(2);
    expect(groups.map((g) => g.length)).toEqual([3, 3]);
    expect(groups.flat().sort()).toEqual([2, 3, 4, 6, 7, 8]);
    for (const g of groups) {
      for (const s of losers) expect([...g].sort()).not.toEqual(s);
    }
    // 1,000 shuffles of 6 teams, 5 calls each, then the swap, which draws nothing.
    expect(rng.calls).toBe(5000);
  });

  test("through the compat ladder too", () => {
    const rng = counted();
    const matches = games.map(({ round, teams, result }) => ({
      round,
      teams: teams as number[],
      result: result as number[],
    }));
    const n = L.nextRound(matches, rng);
    expect(n?.groups.flat().sort()).toEqual([2, 3, 4, 6, 7, 8]);
    expect(rng.calls).toBe(5000);
  });
});
