/**
 * Every time the hall sees is the event's setting with a default (#1486): one table holds each
 * time's range and default, and a value out of its range, of the wrong type or never saved reads
 * as the default, so a screen never breaks.
 */
import { describe, expect, it } from "vitest";
import { DEFAULT_HOLDS, holdsOf } from "../src/compose/arc.js";
import { DEFAULT_TIMES, TIMES, timesOf } from "../src/compose/times.js";

const get = (values: Record<string, unknown>) => (key: string, fallback: unknown) =>
  key in values ? values[key] : fallback;

describe("the screens' times", () => {
  it("are today's values when nothing is saved", () => {
    expect(timesOf(get({}))).toEqual(DEFAULT_TIMES);
    expect(DEFAULT_TIMES).toEqual({
      food_full_minutes: 5,
      milestone_full_seconds: 60,
      photo_pop_seconds: 45,
      takeover_opening_seconds: 90,
      takeover_final_minutes: 5,
      hot_game_seconds: 60,
      box_turn_seconds: 15,
      hero_turn_seconds: 45,
      page_seconds: 8,
      lower_third_seconds: 15,
      news_seconds: 90,
      chip_lead_minutes: 30,
      lower_third_lead_minutes: 15,
      spotlight_lead_minutes: 5,
      milestone_minutes: 5,
      tourney_hot_seconds: 60,
    });
  });

  it("reads each saved value in its range, the default outside it", () => {
    for (const [key, { min, max }] of Object.entries(TIMES)) {
      expect(timesOf(get({ [key]: min }))[key as keyof typeof TIMES]).toBe(min);
      expect(timesOf(get({ [key]: max }))[key as keyof typeof TIMES]).toBe(max);
      const fallback = DEFAULT_TIMES[key as keyof typeof TIMES];
      for (const bad of [min - 1, max + 1, 1.5 + min, "12", null, true])
        expect(timesOf(get({ [key]: bad }))[key as keyof typeof TIMES]).toBe(fallback);
    }
  });

  it("each default sits inside its range", () => {
    for (const { min, max, fallback } of Object.values(TIMES)) {
      expect(fallback).toBeGreaterThanOrEqual(min);
      expect(fallback).toBeLessThanOrEqual(max);
    }
  });

  it("the big moments' holds come from the same table", () => {
    expect(holdsOf(get({}))).toEqual(DEFAULT_HOLDS);
    expect(holdsOf(get({ photo_pop_seconds: 90 })).popMs).toBe(90_000);
  });
});
