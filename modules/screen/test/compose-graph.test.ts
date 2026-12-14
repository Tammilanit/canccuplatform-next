import { describe, expect, it } from "vitest";
import { graphOf, scaleOf } from "../src/compose/graph.js";

// The bar graphs' value scale and hour labels (#523, #527; contracts/screen.md, Widgets).
describe("a graph's value scale", () => {
  it("steps by a round number, from the top down to 0, with two or three lines over the base", () => {
    expect(scaleOf(231)).toEqual([300, 200, 100, 0]);
    expect(scaleOf(110)).toEqual([150, 100, 50, 0]);
    expect(scaleOf(61)).toEqual([75, 50, 25, 0]);
    expect(scaleOf(7)).toEqual([10, 5, 0]);
    expect(scaleOf(200)).toEqual([200, 100, 0]);
  });

  it("steps by 1, 2, 2.5 or 5 of every decade, so the highest bar fills two thirds or more", () => {
    expect(scaleOf(700)).toEqual([750, 500, 250, 0]);
    expect(scaleOf(601)).toEqual([750, 500, 250, 0]);
    expect(scaleOf(6100)).toEqual([7500, 5000, 2500, 0]);
    expect(scaleOf(70_000)).toEqual([75_000, 50_000, 25_000, 0]);
    for (const highest of [4, 13, 61, 140, 333, 601, 749, 1001, 4999, 24_000, 60_100]) {
      const top = scaleOf(highest)[0] as number;
      expect(highest / top, `a peak of ${highest} under a top of ${top}`).toBeGreaterThanOrEqual(
        2 / 3,
      );
    }
  });

  it("keeps whole numbers and two lines for a handful of people or none", () => {
    expect(scaleOf(3)).toEqual([3, 2, 1, 0]);
    expect(scaleOf(1)).toEqual([2, 1, 0]);
    expect(scaleOf(0)).toEqual([2, 1, 0]);
  });
});

/** A Dashboard box (4 of 12 columns) and the Pulse hero (8 of 12), in units of a 16:9 screen. */
const BOX_UNITS = (4 / 12) * (1600 / 9);
const HERO_UNITS = (8 / 12) * (1600 / 9);

const day = (from: number, values: number[]) =>
  values.map((value, i) => ({
    time_text: `${String((from + i) % 24).padStart(2, "0")}:00`,
    value,
  }));

describe("a graph's bars and hours", () => {
  const hours = [
    { time_text: "17:00", value: 40 },
    { time_text: "18:00", value: 231 },
    { time_text: "19:00", value: 150 },
    { time_text: "21:00", value: 0 },
  ];

  it("scales each bar against the scale's top, not the highest hour", () => {
    const graph = graphOf(hours, BOX_UNITS);
    expect(graph.scale).toEqual([{ value: 300 }, { value: 200 }, { value: 100 }, { value: 0 }]);
    expect(graph.points.map((p) => p.level)).toEqual([1, 8, 5, 0]);
  });

  it("labels the hours on its step, and only those", () => {
    expect(graphOf(hours, BOX_UNITS).points.map((p) => p.tick_text)).toEqual([
      undefined,
      "18:00",
      undefined,
      undefined,
    ]);
    // The newest hour is now, its bar still filling: never named (#1102).
    expect(graphOf(hours, HERO_UNITS).points.map((p) => p.tick_text)).toEqual([
      undefined,
      "18:00",
      undefined,
      undefined,
    ]);
    // An absent label, never an undefined one: the fingerprint and the player read the same JSON.
    expect("tick_text" in (graphOf(hours, BOX_UNITS).points[0] ?? {})).toBe(false);
  });

  it("has no scale and no bars without an hour of counts: no data is not zero", () => {
    expect(graphOf([], HERO_UNITS)).toEqual({ scale: [], points: [] });
    // Hours that counted nobody are data: the base scale over empty bars.
    expect(graphOf(day(19, [0, 0, 0]), HERO_UNITS).scale).toEqual([
      { value: 2 },
      { value: 1 },
      { value: 0 },
    ]);
  });

  it("names the last full hour, not now, when none of its step falls among a few hours (#1102)", () => {
    expect(graphOf(day(19, [5, 9, 7]), BOX_UNITS).points.map((p) => p.tick_text)).toEqual([
      undefined,
      "20:00",
      undefined,
    ]);
    expect(graphOf(day(19, [5, 9, 7, 4, 2]), BOX_UNITS).points.map((p) => p.tick_text)).toEqual([
      undefined,
      undefined,
      undefined,
      "22:00",
      undefined,
    ]);
    // A single hour is all there is to name.
    expect(graphOf(day(19, [5]), BOX_UNITS).points.map((p) => p.tick_text)).toEqual(["19:00"]);
  });

  it("names fewer hours the narrower its box, so the labels never meet", () => {
    const named = (units: number) =>
      graphOf(day(0, Array<number>(24).fill(10)), units).points.flatMap((p) => p.tick_text ?? []);
    expect(named(HERO_UNITS)).toEqual(["00:00", "03:00", "06:00", "09:00", "12:00", "15:00", "18:00", "21:00"]); // prettier-ignore
    expect(named(BOX_UNITS)).toEqual(["00:00", "06:00", "12:00", "18:00"]);
    // The Portrait hero, a whole 9:16 screen wide, names every third hour as the Pulse hero does.
    expect(named(100)).toHaveLength(8);
    // A box of 2 of 12 columns has no room for any step: only the last full hour is named (#548,
    // #1102).
    expect(named((2 / 12) * (1600 / 9))).toEqual(["22:00"]);
  });

  it("spaces the labels by bar, so a gap of hours never brings two together (#548)", () => {
    // 21 hours, 03:00–05:00 missing: 00:00 and 06:00 would sit 3 bars apart. The labels keep
    // their spacing from the newest back, so the oldest one gives way.
    const gap = day(0, Array<number>(24).fill(10)).filter((h) => !["03:00", "04:00", "05:00"].includes(h.time_text)); // prettier-ignore
    const points = graphOf(gap, BOX_UNITS).points;
    const at = points.flatMap((p, i) => (p.tick_text === undefined ? [] : [i]));
    const barUnits = (BOX_UNITS - 15) / gap.length;
    for (let k = 1; k < at.length; k++) {
      const [a, b] = [at[k - 1] as number, at[k] as number];
      expect((b - a) * barUnits, `labels on bars ${String(a)} and ${String(b)}`).toBeGreaterThanOrEqual(10); // prettier-ignore
    }
    expect(points.flatMap((p) => p.tick_text ?? [])).toEqual(["06:00", "12:00", "18:00"]);
  });

  it("names the newest hour once it is over: the counts stopped hours ago (#1142)", () => {
    const hours = day(10, [5, 9, 7, 4, 2, 6]);
    const named = (nowText: string) =>
      graphOf(hours, HERO_UNITS, undefined, nowText).points.flatMap((p) => p.tick_text ?? []);
    // At 18:42 the newest hour, 15:00, is three hours old: a whole hour of the step.
    expect(named("18:42")).toEqual(["12:00", "15:00"]);
    // At 15:42 it is the hour going on, its bar still filling (#1102).
    expect(named("15:42")).toEqual(["12:00"]);
    // Past midnight, the hours of the evening before are old too.
    expect(named("01:05")).toEqual(["12:00", "15:00"]);
    // With none of the step among a few hours, the newest is the last full hour to name.
    const few = (nowText: string) =>
      graphOf(day(19, [5, 9, 7]), BOX_UNITS, undefined, nowText).points.map((p) => p.tick_text);
    expect(few("23:10")).toEqual([undefined, undefined, "21:00"]);
    expect(few("21:59")).toEqual([undefined, "20:00", undefined]);
  });

  it("never names the newest hour, now, though it falls on the step (#1102)", () => {
    const named = (units: number) =>
      graphOf(day(19, Array<number>(24).fill(10)), units).points.flatMap((p) => p.tick_text ?? []);
    // 18:00 is now: the last full hour of the step, 12:00 or 15:00, ends the axis.
    expect(named(BOX_UNITS)).toEqual(["00:00", "06:00", "12:00"]);
    expect(named(HERO_UNITS)).toEqual(["21:00", "00:00", "03:00", "06:00", "09:00", "12:00", "15:00"]); // prettier-ignore
    expect(named(100)).toEqual(["21:00", "00:00", "03:00", "06:00", "09:00", "12:00", "15:00"]);
  });
});
