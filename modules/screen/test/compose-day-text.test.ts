/** The day "Today in numbers" names (contracts/screen.md, Widgets: `today_numbers`). */
import { describe, expect, it } from "vitest";
import { dayTextOf } from "../src/compose/day-text.js";

describe("dayTextOf", () => {
  it("keeps the evening's day until 06:00 and turns at 06:00", () => {
    // 2026-03-14 is a Saturday; Helsinki is UTC+2 in March.
    expect(dayTextOf(Date.parse("2026-03-15T03:59:00Z"), "Europe/Helsinki")).toBe("Saturday");
    expect(dayTextOf(Date.parse("2026-03-15T04:00:00Z"), "Europe/Helsinki")).toBe("Sunday");
  });

  it("turns at local 06:00 on the night clocks go back, not an hour early (#1257)", () => {
    // 2026-10-25 04:00 EEST becomes 03:00 EET (01:00 UTC): 05:30 local is 03:30 UTC.
    expect(dayTextOf(Date.parse("2026-10-25T03:30:00Z"), "Europe/Helsinki")).toBe("Saturday");
    expect(dayTextOf(Date.parse("2026-10-25T04:00:00Z"), "Europe/Helsinki")).toBe("Sunday");
  });

  it("turns at local 06:00 on the night clocks go forward", () => {
    // 2026-03-29 03:00 EET becomes 04:00 EEST (01:00 UTC): 06:00 local is 03:00 UTC.
    expect(dayTextOf(Date.parse("2026-03-29T02:59:00Z"), "Europe/Helsinki")).toBe("Saturday");
    expect(dayTextOf(Date.parse("2026-03-29T03:00:00Z"), "Europe/Helsinki")).toBe("Sunday");
  });
});
