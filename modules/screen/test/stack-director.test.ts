// The Director strip's "Today in numbers" (#985): the shot read "Saturday, so far" on a Monday,
// as the fixture named a fixed day. Its day is the server's: the event's zone and today's date,
// the evening's until 06:00.
import { describe, expect, it } from "vitest";
import { todayView } from "./stack/director.mjs";

/** Monday 7 December 2026, 14:00 in Helsinki (UTC+2). */
const MONDAY = Date.UTC(2026, 11, 7, 12);
const HOUR = 3600_000;

describe("the Director strip's day", () => {
  it("is today's weekday in the event's zone", () => {
    expect(todayView("Europe/Helsinki", MONDAY).day_text).toBe("Monday");
  });

  it("keeps the evening's day past midnight, until 06:00", () => {
    // Tuesday 05:59 in Helsinki is still Monday's night; 06:00 is Tuesday.
    expect(todayView("Europe/Helsinki", MONDAY + 16 * HOUR - 60_000).day_text).toBe("Monday");
    expect(todayView("Europe/Helsinki", MONDAY + 16 * HOUR).day_text).toBe("Tuesday");
  });

  it("follows the zone, not the machine's clock", () => {
    // 05:00 UTC on Tuesday is 07:00 in Helsinki (Tuesday) but 00:00 in New York (Monday's night).
    const tuesday = MONDAY + 17 * HOUR;
    expect(todayView("Europe/Helsinki", tuesday).day_text).toBe("Tuesday");
    expect(todayView("America/New_York", tuesday).day_text).toBe("Monday");
  });
});
