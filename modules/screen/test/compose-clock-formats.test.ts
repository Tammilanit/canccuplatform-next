/**
 * A build formats times in every box of every orientation (#1496): building an Intl formatter costs
 * far more than using one, and one per time made a living zone's compose late for its moments.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { windowFrom } from "../src/compose/timeline.js";
import { textOf } from "../src/compose/widgets.js";
import type { ZoneFacts } from "../src/compose/widgets.js";

const facts = (timeZone: string) => ({ timeZone }) as ZoneFacts;

describe("the compose's clock texts", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("builds a time zone's formatter once, not once per time", () => {
    const made = vi.spyOn(Intl, "DateTimeFormat");
    const times = Array.from({ length: 50 }, (_, i) => new Date(Date.UTC(2026, 2, 14, 10, i)).toISOString()); // prettier-ignore
    for (const iso of times) textOf(iso, facts("Europe/Helsinki"));
    for (const iso of times) windowFrom(Date.parse(iso), "Europe/Helsinki");
    expect(made.mock.calls.length).toBeLessThanOrEqual(2);
  });

  it("still says each time in its own zone", () => {
    const iso = "2026-03-14T10:05:00Z";
    expect(textOf(iso, facts("Europe/Helsinki"))).toBe("12:05");
    expect(textOf(iso, facts("America/New_York"))).toBe("06:05");
    expect(windowFrom(Date.parse(iso), "Asia/Kolkata")).toBe(Date.parse("2026-03-14T09:30:00Z"));
    expect(windowFrom(Date.parse(iso), "UTC")).toBe(Date.parse("2026-03-14T10:00:00Z"));
  });
});
