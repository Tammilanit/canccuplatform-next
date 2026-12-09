/**
 * A list's moves (#1030, D16–D20): a row's place against its place before, the way Top games has
 * always drawn them, for Playing now and Voice rooms too.
 */
import { describe, expect, it } from "vitest";
import { placeMove, placesBefore } from "../src/compose/list-move.js";

const T0 = Date.parse("2026-03-14T18:00:00Z");
const MIN = 60_000;

describe("placeMove", () => {
  it("names the places a row climbed or fell, flat when it kept its place, new when absent", () => {
    expect(placeMove(2, 4)).toEqual({ move: "up", moved: 2 });
    expect(placeMove(3, 2)).toEqual({ move: "down", moved: 1 });
    expect(placeMove(1, 1)).toEqual({ move: "flat" });
    expect(placeMove(5, undefined)).toEqual({ tag: "new" });
  });
});

describe("placesBefore", () => {
  const counts = (minutes: number) =>
    Array.from({ length: minutes + 1 }, (_, i) => ({
      at: T0 - (minutes - i) * MIN,
      games: i < 10 ? { a: 9, b: 4, c: 6 } : { a: 3, b: 12, c: 6 },
    }));

  it("ranks the 10 minutes before the last 10, busiest first", () => {
    const places = placesBefore(counts(20), (c) => c.games, T0);
    expect(places && Object.fromEntries(places)).toEqual({ a: 1, c: 2, b: 3 });
  });

  it("gives no places under 20 minutes of counts", () => {
    expect(placesBefore(counts(15), (c) => c.games, T0)).toBeUndefined();
  });

  it("leaves out what had no one before", () => {
    const zero = [20, 15, 0].map((m) => ({
      at: T0 - m * MIN,
      games: { a: 2, z: m === 0 ? 5 : 0 },
    }));
    const places = placesBefore(zero, (c) => c.games, T0);
    expect(places && Object.fromEntries(places)).toEqual({ a: 1 });
  });
});
