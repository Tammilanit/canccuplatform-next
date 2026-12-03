// Q2: finals-core v1.0.1's rankings tests through bands and points with presets.finals.
import { expect, test } from "vitest";
import { bands, points, presets, rate, type Game, type Id } from "../src/index.js";

const { formats: F, tables: T, rating } = presets.finals;
const m = (round: number, group: number, teams: Id[], result: Id[]): Game => ({
  round,
  group,
  teams,
  result,
});
const deltas = (name: keyof typeof F, games: Game[], ids: Id[]) =>
  Object.fromEntries(bands(F[name], games, ids).map((b) => [b.id, points(T[name], b.band)]));

test("eight: champion, finalist, semifinal tier, others", () => {
  const games = [m(3, 0, [1, 2, 3, 4, 5, 6], [1, 2]), m(4, 0, [1, 2], [1]), m(4, 0, [1, 2], [1])];
  expect(deltas("eight", games, [1, 2, 3, 4, 5, 6, 7, 8])).toEqual({
    1: 3,
    2: 2,
    3: 1,
    4: 1,
    5: 1,
    6: 1,
    7: -2,
    8: -2,
  });
});

test("twelve: bigger deltas, semifinal is round 5", () => {
  const games = [m(5, 0, [1, 2, 3, 4], [1, 2]), m(6, 0, [1, 2], [2]), m(6, 0, [1, 2], [2])];
  expect(deltas("twelve", games, [1, 2, 3, 4, 5])).toEqual({ 1: 3, 2: 4, 3: 2, 4: 2, 5: -2 });
});

test("three: no tier, others get -1", () => {
  const games = [
    m(1, 0, [1, 2, 3], [1]),
    m(2, 0, [2, 3], [2]),
    m(3, 0, [1, 2], [2]),
    m(3, 0, [1, 2], [2]),
  ];
  expect(deltas("three", games, [1, 2, 3])).toEqual({ 1: 1, 2: 2, 3: -1 });
});

test("fourqc: every round 2 team is in the tier", () => {
  const games = [
    m(1, 0, [1, 2, 3, 4], [1]),
    m(2, 0, [2, 3, 4], [3]),
    m(3, 0, [1, 3], [1]),
    m(3, 0, [1, 3], [1]),
  ];
  expect(deltas("fourqc", games, [1, 2, 3, 4])).toEqual({ 1: 3, 2: 1, 3: 2, 4: 1 });
});

test("four: only round 2 winners are in the tier", () => {
  const games = [
    m(1, 0, [1, 2, 3, 4], [1]),
    m(2, 0, [2, 3, 4], [3]),
    m(2, 0, [2, 3, 4], [3]),
    m(3, 0, [1, 3], [3]),
    m(3, 0, [1, 3], [3]),
  ];
  expect(deltas("four", games, [1, 2, 3, 4])).toEqual({ 1: 2, 2: -2, 3: 3, 4: -2 });
});

test("rate keeps ratings in 0..100", () => {
  expect(rate(3, -8, rating)).toBe(0);
  expect(rate(99, 21, rating)).toBe(100);
  expect(rate(40, 2, rating)).toBe(42);
});
