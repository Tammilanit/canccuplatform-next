/**
 * The organiser's times (#1485; contracts/moments.md, Times on the screens): every time the hall
 * sees that is not a rule's, a cue's or a story's own, with its default and range in one place. A
 * stored value that is missing or out of its range reads as the default, so a screen never breaks.
 */
import { describe, expect, it } from "vitest";
import { DEFAULT_TIMES, TIMES, checkTimes, mergeTimes, timesOf } from "../src/times.js";

describe("the event's times", () => {
  it("are today's values when nothing is saved", () => {
    expect(DEFAULT_TIMES).toEqual({
      updated_seconds: 60,
      all_clear_seconds: 60,
      hype_build_minutes: 60,
      hype_fall_minutes: 20,
    });
    expect(timesOf({})).toEqual(DEFAULT_TIMES);
    expect(timesOf(null)).toEqual(DEFAULT_TIMES);
  });

  it("read a saved value and fall back field by field on a bad one", () => {
    expect(
      timesOf({
        updated_seconds: 120,
        all_clear_seconds: "90",
        hype_build_minutes: 9999,
        hype_fall_minutes: 0,
        unknown: 5,
      }),
    ).toEqual({
      updated_seconds: 120,
      all_clear_seconds: 60,
      hype_build_minutes: 60,
      hype_fall_minutes: 0,
    });
  });

  it("refuse a value outside its range, a fraction and an unknown name", () => {
    expect(checkTimes({ updated_seconds: 600 })).toBeNull();
    for (const [k, r] of Object.entries(TIMES)) {
      expect(checkTimes({ [k]: r.min - 1 }), k).toMatch(/\d+ to \d+/);
      expect(checkTimes({ [k]: r.max + 1 }), k).toMatch(/\d+ to \d+/);
      expect(checkTimes({ [k]: r.min + 0.5 }), k).not.toBeNull();
    }
    expect(checkTimes({ nap_seconds: 3 })).toBe("`times` has no `nap_seconds`.");
    expect(checkTimes([])).toBe("`times` is an object.");
  });

  it("refuse a name every object inherits, not crash on it", () => {
    for (const k of ["toString", "constructor", "hasOwnProperty", "__proto__"])
      expect(checkTimes(JSON.parse(`{"${k}": 5}`)), k).toBe(`\`times\` has no \`${k}\`.`);
  });

  it("keep what a save leaves out", () => {
    const saved = mergeTimes({ ...DEFAULT_TIMES, hype_fall_minutes: 5 }, { updated_seconds: 30 });
    expect(timesOf(saved)).toEqual({ ...DEFAULT_TIMES, updated_seconds: 30, hype_fall_minutes: 5 });
  });
});
