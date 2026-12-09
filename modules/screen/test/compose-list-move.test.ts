/**
 * A list's moves (#1030, D16–D20): a row's place against its place before, the way Top games has
 * always drawn them, for Playing now and Voice rooms too.
 */
import { describe, expect, it } from "vitest";
import { playingView, voiceView } from "../src/compose/bot-live.js";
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

describe("ties keep one order in both windows", () => {
  const hist = (rooms: Record<string, number>) =>
    [25, 15, 0].map((m) => ({
      at: T0 - m * MIN,
      rooms,
    }));

  it("Voice rooms tied in both windows read flat when the bot sends them in reverse order", () => {
    const rooms = [
      { channel_id: "cB", name: "B", member_count: 5 },
      { channel_id: "cA", name: "A", member_count: 5 },
    ];
    const view = voiceView(rooms, hist({ cA: 5, cB: 5 }), T0) as {
      rooms: { name: string; move?: string }[];
    };
    expect(view.rooms.map((r) => [r.name, r.move])).toEqual([
      ["A", "flat"],
      ["B", "flat"],
    ]);
  });

  it("Playing now games tied in both windows read flat in reverse key order", () => {
    const games = [
      { game_id: "g2", application_id: "2", name: "Two", player_count: 1 },
      { game_id: "g1", application_id: "1", name: "One", player_count: 1 },
    ];
    const history = [25, 15, 0].map((m) => ({
      at: T0 - m * MIN,
      games: { g1: 1, g2: 1 },
    }));
    const view = playingView(games, history, T0) as {
      games: { name: string; move?: string }[];
    };
    expect(view.games.map((g) => g.move)).toEqual(["flat", "flat"]);
  });
});
