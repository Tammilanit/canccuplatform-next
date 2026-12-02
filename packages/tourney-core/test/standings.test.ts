import { describe, expect, test } from "vitest";
import { points, standings } from "../src/index.js";

const D3 = ["points", "firsts", "played", "tie_break"] as const;
const rows = [
  { id: "b", entries: [{ points: 2 }, { points: 2 }] },
  { id: "c", entries: [{ points: 4, place: 1 }] },
  { id: "a", entries: [{ points: 3, place: 1 }, { points: 1 }] },
  { id: "d", entries: [{ points: 1 }] },
  { id: "e", entries: [{ points: 1 }] },
];
const brief = (list: ReturnType<typeof standings>) => list.map((r) => [r.id, r.rank, r.tied]);

describe("standings (D3)", () => {
  test("points, then more firsts, then more played; the rest share a rank", () => {
    const list = standings(rows, D3);
    expect(brief(list)).toEqual([
      ["a", 1, false],
      ["c", 2, false],
      ["b", 3, false],
      ["d", 4, true],
      ["e", 4, true],
    ]);
    expect(list[0]).toMatchObject({ points: 4, firsts: 1, played: 2 });
  });

  test("the recorded tie-break order settles the last tie; unlisted ids stay tied after it", () => {
    expect(brief(standings(rows, D3, { tie_break_order: ["e"] })).slice(3)).toEqual([
      ["e", 4, false],
      ["d", 5, false],
    ]);
  });

  test("a shorter chain leaves more ties", () => {
    expect(brief(standings(rows, ["points"]))).toEqual([
      ["b", 1, true],
      ["c", 1, true],
      ["a", 1, true],
      ["d", 4, true],
      ["e", 4, true],
    ]);
  });

  test("aggregate best takes each row's best entry", () => {
    const list = standings(rows, ["points"], { aggregate: "best" });
    expect(list.map((r) => [r.id, r.points, r.rank])).toEqual([
      ["c", 4, 1],
      ["a", 3, 2],
      ["b", 2, 3],
      ["d", 1, 4],
      ["e", 1, 4],
    ]);
  });

  test("a no-show counts its points but not as played", () => {
    const list = standings(
      [
        { id: 1, entries: [{ points: 1 }, { points: 0, no_show: true }] },
        { id: 2, entries: [{ points: 1 }] },
      ],
      D3,
    );
    expect(list.map((r) => [r.id, r.played, r.tied])).toEqual([
      [1, 1, true],
      [2, 1, true],
    ]);
  });
});

describe("points", () => {
  const table = { ranks: [3, 2, 1], rest: 0, no_show: -1 };
  test("a band's points, the rest for no band or a band past the table", () => {
    expect(points(table, 1)).toBe(3);
    expect(points(table, 3)).toBe(1);
    expect(points(table, 4)).toBe(0);
    expect(points(table, null)).toBe(0);
  });
  test("a no-show takes the table's no_show, or its rest", () => {
    expect(points(table, null, { no_show: true })).toBe(-1);
    expect(points({ ranks: [3], rest: 1 }, 1, { no_show: true })).toBe(1);
  });
});
