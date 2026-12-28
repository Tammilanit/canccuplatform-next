/**
 * The Ticker page's line (src/studio/ticker-view.ts; #878, mockup 09 A): a person's line says who
 * set it, by the platform name they had then; a window's line says "Scheduled"; a line saved
 * before Screen kept the name says only where it was set, never a guess.
 */
import { describe, expect, it } from "vitest";
import type { TickerForCrew } from "../src/ticker/resolve.js";
import { translator } from "../src/studio/messages.js";
import { tickerView } from "../src/studio/ticker-view.js";
import type { ViewContext } from "../src/studio/views.js";

const c: ViewContext = {
  t: translator("en"),
  rights: new Set(["screen.ticker.write"]),
  nowMs: 0,
  timeZone: "UTC",
  startUrl: null,
};
const NONE = { held: [], zone_count: 1 };
const line = (over: Partial<TickerForCrew>): string =>
  String(
    tickerView(
      c,
      {
        text: "Pizza last call",
        until: "2026-01-01T21:00:00.000Z",
        source: "admin",
        set_by_name: null,
        ...over,
      },
      NONE,
    ),
  );

describe("the Ticker page's line", () => {
  it("names who set a person's line", () => {
    expect(line({ set_by_name: "Crew One" })).toContain("Set by Crew One · until 21:00");
    expect(line({ source: "bot", set_by_name: "Crew One", until: null })).toContain(
      "Set by Crew One · no end",
    );
  });

  it("escapes the name", () => {
    const body = line({ set_by_name: "<b>Crew</b>" });
    expect(body).not.toContain("<b>Crew</b>");
    expect(body).toContain("Set by &lt;b&gt;Crew&lt;/b&gt;");
  });

  it("says a window's line is scheduled, naming no one", () => {
    const body = line({ source: "window", set_by_name: null });
    expect(body).toContain("Scheduled · until 21:00");
    expect(body).not.toContain("Set by");
  });

  it("names no one for a line saved before the name was kept", () => {
    const body = line({ set_by_name: null });
    expect(body).toContain("Set in Studio · until 21:00");
    expect(body).not.toContain("Set by");
    expect(body).not.toMatch(/unknown/i);
  });

  // The line as plain text, not a box, and a form of a form page's width (#1699).
  it("shows the line as plain text above a form of normal width", () => {
    const body = line({ set_by_name: "Crew One" });
    expect(body).toMatch(
      /^<div class="lanstage-form-page">\s*<section class="lanstage-form-section" data-live="ticker-now">/,
    );
    expect(body).toMatch(/<form\s+class="lanstage-form"\s+data-ticker/);
    expect(body).not.toContain("lanstage-card");
    expect(body.trimEnd()).toMatch(/<\/form>\s*<\/div>$/);
  });
});
