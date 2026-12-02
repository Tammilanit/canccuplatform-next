import { at } from "./at.js";
import { describe, expect, test } from "vitest";
import { build_teams, rng_from_seed } from "../src/index.js";

const players = (strengths: number[]) => strengths.map((strength, i) => ({ id: i + 1, strength }));
const ids = (t: { players: { id: number }[] }) => t.players.map((p) => p.id).sort((a, b) => a - b);

/** The smallest spread over every split of `list` into teams of `size`, by brute force. */
function bestSpread(list: { strength: number }[], size: number): number {
  let best = Infinity;
  const go = (rest: { strength: number }[], sums: number[]): void => {
    if (!rest.length) {
      best = Math.min(best, Math.max(...sums) - Math.min(...sums));
      return;
    }
    const [first, ...others] = rest as [{ strength: number }, ...{ strength: number }[]];
    const pick = (from: number, chosen: number[]): void => {
      if (chosen.length === size - 1) {
        const team = chosen.reduce((a, i) => a + at(others, i).strength, first.strength);
        go(
          others.filter((_, k) => !chosen.includes(k)),
          [...sums, team],
        );
        return;
      }
      for (let i = from; i < others.length; i++) pick(i + 1, [...chosen, i]);
    };
    pick(0, []);
  };
  go(list, []);
  return best;
}

describe("build_teams at any size", () => {
  for (const size of [1, 2, 4, 5]) {
    test(`teams of ${size}: everyone once, the most even sums`, () => {
      const list = players(
        [90, 72, 65, 50, 50, 41, 30, 12, 9, 3].slice(0, size === 1 ? 4 : size * 2),
      );
      const { teams, together } = build_teams(list, { size, rng: rng_from_seed(size) });
      expect(together).toEqual([]);
      expect(teams.every((t) => t.players.length === size)).toBe(true);
      expect(teams.flatMap(ids).sort((a, b) => a - b)).toEqual(list.map((p) => p.id));
      const sums = teams.map((t) => t.strength);
      expect(Math.max(...sums) - Math.min(...sums)).toBe(bestSpread(list, size));
    });
  }

  test("a count that is not a multiple of the size is a RangeError", () => {
    expect(() => build_teams(players([1, 2, 3]), { size: 2, rng: rng_from_seed(1) })).toThrow(
      RangeError,
    );
  });
});

describe("keep-apart pairs", () => {
  test("a pair is never in one team, even when it would be the most even", () => {
    // 1 + 2 and 3 + 4 are the only perfectly even teams of two.
    const list = players([100, 0, 60, 40, 55, 45, 70, 30]);
    for (let seed = 1; seed <= 50; seed++) {
      const { teams, together } = build_teams(list, {
        size: 2,
        rng: rng_from_seed(seed),
        apart: [
          [1, 2],
          [3, 4],
        ],
      });
      expect(together).toEqual([]);
      for (const t of teams) {
        expect(ids(t)).not.toEqual([1, 2]);
        expect(ids(t)).not.toEqual([3, 4]);
      }
    }
  });

  test("finds the one split that keeps every pair apart", () => {
    // 1 is kept from 2..5 and 6 from 7..10: only {1,7,8,9,10} and {2,3,4,5,6} work.
    const apart: [number, number][] = [
      [1, 2],
      [1, 3],
      [1, 4],
      [1, 5],
      [6, 7],
      [6, 8],
      [6, 9],
      [6, 10],
    ];
    const list = players([50, 50, 50, 50, 50, 50, 50, 50, 50, 50]);
    const { teams, together } = build_teams(list, { size: 5, rng: rng_from_seed(9), apart });
    expect(together).toEqual([]);
    expect(teams.map(ids).sort((a, b) => (a[0] ?? 0) - (b[0] ?? 0))).toEqual([
      [1, 7, 8, 9, 10],
      [2, 3, 4, 5, 6],
    ]);
  });

  test("says which pairs share a team when no split keeps them all apart", () => {
    const { teams, together } = build_teams(players([10, 20, 30, 40]), {
      size: 2,
      rng: rng_from_seed(1),
      apart: [
        [1, 2],
        [1, 3],
        [1, 4],
      ],
    });
    expect(teams.length).toBe(2);
    expect(together.length).toBe(1);
    expect(together[0]?.[0]).toBe(1);
  });
});
