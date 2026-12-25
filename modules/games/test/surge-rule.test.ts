/** The surge rule alone (contracts/games.md, Surges): the rising rule, the cool-down and the end. */
import { describe, expect, it } from "vitest";
import { replay, step } from "../src/surge-rule.js";
import type { Minute, SurgeRule, SurgeState } from "../src/surge-rule.js";

const MIN = 60_000;
const T0 = Date.parse("2026-12-18T18:00:00Z");
const RULE: SurgeRule = { on: true, threshold: 4, rise: 2, cooldownMinutes: 15 };

/** One minute per entry, from T0: each a game's players (absent: nobody). */
const minutes = (...counts: Record<string, number>[]): Minute[] =>
  counts.map((c, i) => ({ at: T0 + i * MIN, counts: new Map(Object.entries(c)) }));

/** Runs the minutes through `step` one by one, as the consumer does, and lists what happened. */
function run(rule: SurgeRule, ms: Minute[], since = new Map<string, number>()): string[] {
  const out: string[] = [];
  let state: SurgeState = { surges: [] };
  ms.forEach((m, i) => {
    const r = step(rule, ms.slice(0, i), m, state, since);
    state = r.state;
    for (const s of r.started) out.push(`${i} start ${s.game_id} ${s.players}`);
    for (const s of r.ended) out.push(`${i} end ${s.game_id} ${s.players}`);
  });
  return out;
}

describe("the rising rule", () => {
  it("starts when players reach the threshold and rose by surge_rise within 10 minutes", () => {
    expect(run(RULE, minutes({ a: 2 }, { a: 3 }, { a: 4 }))).toEqual(["2 start a 4"]);
  });

  it("does not start for a game at the threshold all evening (a level, not a rise)", () => {
    const flat = Array.from({ length: 30 }, () => ({ a: 8 }));
    expect(run(RULE, minutes(...flat))).toEqual([]);
  });

  it("counts the rise from the lowest minute of the last 10, a game absent there at 0", () => {
    expect(run(RULE, minutes({}, { a: 3 }, { a: 3 }, { a: 4 }))).toEqual(["3 start a 4"]);
    // The low 11 minutes back is out of the window: 3 → 4 is a rise of 1.
    const old = [{ a: 2 }, ...Array.from({ length: 10 }, () => ({ a: 3 })), { a: 4 }];
    expect(run(RULE, minutes(...old))).toEqual([]);
  });

  it("needs a minute to rise from: the first minute counted never starts one", () => {
    expect(run(RULE, minutes({ a: 9 }))).toEqual([]);
  });

  it("needs the game counted in the last 10 minutes: one just un-ignored does not start", () => {
    // Other games were counted, this one never was: nothing to rise from, no false "is hot".
    expect(run(RULE, minutes({ b: 1 }, { b: 1 }, { a: 6, b: 1 }))).toEqual([]);
    // Once counted in the window, its rise counts from there.
    expect(run(RULE, minutes({ b: 1 }, { a: 2, b: 1 }, { a: 4, b: 1 }))).toEqual(["2 start a 4"]);
    expect(run({ ...RULE, rise: 0 }, minutes({ b: 1 }, { a: 6, b: 1 }))).toEqual(["1 start a 6"]);
  });

  it("leaves a game's minutes before its un-ignore out of its rise (#1590)", () => {
    // Un-ignored at minute 2 while 6 play: minutes 0 and 1 (ignored, so absent) are no ground.
    const since = new Map([["a", T0 + 2 * MIN]]);
    const ms = minutes({ b: 1 }, { b: 1 }, { a: 6, b: 1 }, { a: 6, b: 1 }, { a: 6, b: 1 });
    expect(run(RULE, ms, since)).toEqual([]);
    // A real rise after the un-ignore still counts, and other games keep all their minutes.
    const rise = minutes({ b: 1 }, { b: 1 }, { a: 4, b: 1 }, { a: 4, b: 1 }, { a: 6, b: 4 });
    expect(run(RULE, rise, since)).toEqual(["4 start a 6", "4 start b 4"]);
  });

  it("leaves out a game's minutes after its un-ignore that still miss it (#1590)", () => {
    // The bot's copy of the entries lags: minute 1, counted after the un-ignore, still misses a.
    const since = new Map([["a", T0 + MIN / 2]]);
    const ms = minutes({ b: 1 }, { b: 1 }, { a: 9 }, { a: 9 }, { a: 9 });
    expect(run(RULE, ms, since)).toEqual([]);
    // From its first counted minute on, a real rise still counts.
    const rise = minutes({ b: 1 }, { b: 1 }, { a: 4 }, { a: 6 });
    expect(run(RULE, rise, since)).toEqual(["3 start a 6"]);
  });

  it("surge_rise +4 needs a rise of four", () => {
    const rule = { ...RULE, rise: 4 };
    expect(run(rule, minutes({ a: 2 }, { a: 5 }))).toEqual([]);
    expect(run(rule, minutes({ a: 1 }, { a: 5 }))).toEqual(["1 start a 5"]);
  });

  it("surge_rise off is the level rule: the threshold alone", () => {
    const rule = { ...RULE, rise: 0 };
    expect(run(rule, minutes({ a: 8 }))).toEqual(["0 start a 8"]);
    expect(run(rule, minutes({ a: 3 }, { a: 4 }))).toEqual(["1 start a 4"]);
  });

  it("starts nothing while surges are off", () => {
    expect(run({ ...RULE, on: false }, minutes({ a: 0 }, { a: 6 }))).toEqual([]);
  });

  it("starts each game on its own", () => {
    expect(run(RULE, minutes({ a: 1, b: 1 }, { a: 5, b: 2 }, { a: 5, b: 6 }))).toEqual([
      "1 start a 5",
      "2 start b 6",
    ]);
  });
});

describe("the end and the cool-down", () => {
  it("ends after two intervals in a row below the threshold", () => {
    const ms = minutes({ a: 0 }, { a: 6 }, { a: 3 }, { a: 5 }, { a: 3 }, { a: 2 });
    expect(run(RULE, ms)).toEqual(["1 start a 6", "5 end a 2"]);
  });

  it("does not start the game again while it surges", () => {
    expect(run(RULE, minutes({ a: 0 }, { a: 4 }, { a: 7 }, { a: 9 }))).toEqual(["1 start a 4"]);
  });

  it("holds a new surge until the cool-down from the start has passed", () => {
    // Start at 1, end at 3; the rise again at 5 is inside 15 minutes from 1, the one at 17 is not.
    const quiet = Array.from({ length: 9 }, () => ({ a: 0 }));
    const ms = minutes(
      { a: 0 },
      { a: 6 },
      { a: 0 },
      { a: 0 },
      { a: 0 },
      { a: 6 },
      ...quiet,
      { a: 0 },
      { a: 0 },
      { a: 6 },
    );
    expect(run(RULE, ms)).toEqual(["1 start a 6", "3 end a 0", "17 start a 6"]);
  });

  it("ends a surge also while surges are off", () => {
    const state = step(RULE, minutes({ a: 0 }), minutes({}, { a: 6 })[1] as Minute, {
      surges: [],
    }).state;
    const off = { ...RULE, on: false };
    const one = step(off, [], { at: T0 + 2 * MIN, counts: new Map() }, state);
    const two = step(off, [], { at: T0 + 3 * MIN, counts: new Map() }, one.state);
    expect(two.ended.map((s) => s.game_id)).toEqual(["a"]);
  });
});

describe("replay (the 24-hour preview)", () => {
  it("lists the surges the minutes would have made under the given rule", () => {
    const ms = minutes({ a: 0, b: 0 }, { a: 6 }, { a: 1 }, { a: 1 }, { b: 9 });
    expect(replay(RULE, ms)).toEqual([
      { game_id: "a", started_at: T0 + MIN, ended_at: T0 + 3 * MIN, players: 6 },
      { game_id: "b", started_at: T0 + 4 * MIN, ended_at: null, players: 9 },
    ]);
    expect(replay({ ...RULE, threshold: 10 }, ms)).toEqual([]);
  });

  it("leaves a game's minutes before its un-ignore out, as the live minute does", () => {
    const ms = minutes({ b: 1 }, { b: 1 }, { a: 6, b: 1 }, { a: 6, b: 1 });
    expect(replay(RULE, ms).map((s) => s.game_id)).toEqual(["a"]);
    expect(replay(RULE, ms, new Map([["a", T0 + 2 * MIN]]))).toEqual([]);
  });

  it("keeps a surge from before the game was ignored and un-ignored (#1590)", () => {
    // Surges at minute 1, ignored at minutes 5 and 6 (absent), un-ignored before minute 7.
    const ms = minutes(
      { a: 1 },
      { a: 6 },
      { a: 6 },
      { a: 6 },
      { a: 6 },
      {},
      {},
      { a: 6 },
      { a: 6 },
    );
    const surge = { game_id: "a", started_at: T0 + MIN, ended_at: T0 + 6 * MIN, players: 6 };
    expect(replay(RULE, ms)).toEqual([surge]);
    expect(replay(RULE, ms, new Map([["a", T0 + 7 * MIN]]))).toEqual([surge]);
  });
});
