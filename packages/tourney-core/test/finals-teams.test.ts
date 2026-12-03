// Q2: finals-core v1.0.1's team builder tests through build_teams at size 3.
import { at } from "./at.js";
import { expect, test } from "vitest";
import { build_teams, type Rng } from "../src/index.js";

// Deterministic rng (LCG) so runs are repeatable, as v1's tests have it.
const seeded =
  (seed: number): Rng =>
  () =>
    (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32;
const players = (strengths: number[]) => strengths.map((strength, i) => ({ id: i + 1, strength }));
type P = { id: number; strength: number };

/** The smallest possible spread between team sums, by brute force over all splits into 3s. */
function bestSpread(list: P[]): number {
  let best = Infinity;
  const go = (rest: P[], sums: number[]): void => {
    if (!rest.length) {
      best = Math.min(best, Math.max(...sums) - Math.min(...sums));
      return;
    }
    const [first, ...others] = rest as [P, ...P[]];
    for (let i = 0; i < others.length; i++) {
      for (let j = i + 1; j < others.length; j++) {
        const left = others.filter((_, k) => k !== i && k !== j);
        go(left, [...sums, first.strength + at(others, i).strength + at(others, j).strength]);
      }
    }
  };
  go(list, []);
  return best;
}

test("every player lands in exactly one team of 3 and sums are correct", () => {
  const list = players([90, 80, 70, 60, 50, 40, 30, 20, 10]);
  const { teams } = build_teams(list, { size: 3, rng: seeded(1) });
  expect(teams.length).toBe(3);
  for (const t of teams) {
    expect(t.players.length).toBe(3);
    expect(t.strength).toBe(t.players.reduce((a, p) => a + p.strength, 0));
  }
  expect(teams.flatMap((t) => t.players.map((p) => p.id)).sort((a, b) => a - b)).toEqual(
    list.map((p) => p.id),
  );
});

test("keeps the extra fields of each player object", () => {
  const list = players([10, 20, 30]);
  const [team] = build_teams(list, { size: 3, rng: seeded(2) }).teams;
  for (const p of team?.players ?? []) expect(list.includes(p)).toBe(true);
});

test("finds the most even split", () => {
  const cases: [number, number[]][] = [
    [3, [90, 80, 70, 30, 20, 10]],
    [4, [100, 95, 60, 55, 50, 45, 10, 5, 0]],
  ];
  for (const [seed, strengths] of cases) {
    const list = players(strengths);
    const sums = build_teams(list, { size: 3, rng: seeded(seed) }).teams.map((t) => t.strength);
    expect(Math.max(...sums) - Math.min(...sums)).toBe(bestSpread(list));
  }
});

test("the same seed gives the same teams", () => {
  const list = players([50, 40, 30, 20, 10, 0]);
  expect(build_teams(list, { size: 3, rng: seeded(5) })).toEqual(
    build_teams(list, { size: 3, rng: seeded(5) }),
  );
});
