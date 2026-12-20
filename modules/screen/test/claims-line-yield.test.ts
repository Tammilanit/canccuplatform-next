/**
 * An announcement in the hero is in no other place (#899; contracts/screen.md, Moments drive it:
 * claims): where its card holds `hero` or `full`, its ticker line is `hidden` and out of the
 * ticker region, so the zone's own ticker (the crew's line, a window) runs there.
 */
import { describe, expect, it } from "vitest";
import type { BuildInput } from "../src/compose/build.js";
import { overrideOf } from "../src/compose/claims.js";
import type { Override } from "../src/compose/claims.js";
import type { ZoneFacts } from "../src/compose/widgets.js";
import { placeZone } from "../src/compose/zone-claims.js";

const NOW = new Date("2026-01-01T23:18:00Z");
const SENT = "2026-01-01T23:16:00.000Z";
const CARD_AT = "2026-01-01T23:16:00.001Z";
const ENDS = "2026-01-01T23:21:00.000Z";

const facts: ZoneFacts = {
  now: NOW,
  timeZone: "Europe/Helsinki",
  origin: "https://demo.example",
  eventName: "Demo Event",
  logoUrl: null,
  agenda: { current: [], next: [] },
  venue: null,
  ticker: { text: "Crew line", until: "2026-01-01T23:20:00Z", source: "bot" },
  food: { orders: [], names: true },
};

const input = (regions: Record<string, Record<string, unknown>> = {}) =>
  ({
    zone: { key: "main", regions, layoutId: "pulse" },
    windowLayoutId: null,
    themeLayouts: [],
    portrait: false,
    facts,
  }) as Omit<BuildInput, "showcase">;

function parsed(v: Record<string, unknown>): Override {
  const o = overrideOf(v);
  if (o === null) throw new Error(`fixture ${String(v.id)} does not parse`);
  return o;
}

const source = (ref: string) => ({ module: "moments", event_id: null, ref });

/** Moments' card of an announcement (moments.md, Announcements by level), Important by default. */
function card(ref = "an_1", over: Record<string, unknown> = {}): Override {
  return parsed({
    id: `ov_card_${ref}`,
    kind: "block",
    zones: [],
    rank: 70,
    source: source(ref),
    template: "announcement",
    content: { title: "Doors close", body: "", level: "important", starts_at: SENT },
    regions: ["hero", "full", "rail", "ticker"],
    hero_min_share: 0.35,
    keep_ticker: true,
    starts_at: CARD_AT,
    expires_at: ENDS,
    ends_at: null,
    ...over,
  });
}

/** Its ticker line: the same source, a millisecond earlier, the ticker role only. */
function line(ref = "an_1"): Override {
  return parsed({
    id: `ov_line_${ref}`,
    kind: "block",
    zones: [],
    rank: 70,
    source: source(ref),
    template: "ticker",
    content: { text: "Doors close", until: ENDS, source: "moments", urgent: false, updated: false },
    regions: ["ticker"],
    starts_at: SENT,
    expires_at: ENDS,
    ends_at: null,
  });
}

const claimIn = (view: ReturnType<typeof placeZone>, role: string) =>
  view.regions.find((r) => r.role === role)?.claim?.override_id ?? null;

describe("an announcement's line where its card holds the hero", () => {
  it("draws the card in the hero and leaves the ticker to the zone's own line", () => {
    const view = placeZone(input(), [line(), card()], false);
    expect(claimIn(view, "hero")).toBe("ov_card_an_1");
    expect(claimIn(view, "ticker")).toBeNull();
    expect(view.hidden).toEqual(["ov_line_an_1"]);
    expect(view.placed).toEqual([{ override_id: "ov_card_an_1", role: "hero" }]);
    const ticker = view.regions.find((r) => r.role === "ticker");
    expect(ticker?.widgets.map((w) => w.view.text)).toContain("Crew line");
  });

  it("leaves the ticker free for another claim, which takes it", () => {
    const other = { ...line("an_2"), starts_at: "2026-01-01T23:10:00.000Z" };
    const view = placeZone(input(), [line(), card(), other], false);
    expect(claimIn(view, "ticker")).toBe("ov_line_an_2");
    expect(view.hidden).toEqual(["ov_line_an_1"]);
  });

  it("hides the line too where the card goes full screen, the ticker running under it", () => {
    const view = placeZone(input({ hero: { hidden: true } }), [line(), card()], false);
    expect(claimIn(view, "full")).toBe("ov_card_an_1");
    expect(claimIn(view, "ticker")).toBeNull();
    expect(view.hidden).toEqual(["ov_line_an_1"]);
  });

  it("draws the line in the ticker where the card took the rail", () => {
    const railed = card("an_1", { regions: ["hero", "rail", "ticker"], keep_ticker: false });
    const view = placeZone(input({ hero: { hidden: true } }), [line(), railed], false);
    expect(claimIn(view, "rail")).toBe("ov_card_an_1");
    expect(claimIn(view, "ticker")).toBe("ov_line_an_1");
    expect(view.hidden).toEqual([]);
  });

  // #1328: a card hidden under a higher full claim shows nowhere, so its line must not yield.
  it("keeps the line of a card hidden under another full claim that keeps the ticker", () => {
    const takeover = card("an_9", { rank: 90, regions: ["full"], keep_ticker: true });
    const view = placeZone(input(), [takeover, line("an_2"), card("an_2")], false);
    expect(claimIn(view, "full")).toBe("ov_card_an_9");
    expect(claimIn(view, "hero")).toBe("ov_card_an_2");
    expect(claimIn(view, "ticker")).toBe("ov_line_an_2");
    expect(view.regions.find((r) => r.role === "ticker")?.claim?.hidden).toBe(false);
    expect(view.hidden).toEqual(["ov_card_an_2"]);
  });

  it("keeps another announcement's line: only the card's own line yields", () => {
    const view = placeZone(input(), [line("an_2"), card()], false);
    expect(claimIn(view, "hero")).toBe("ov_card_an_1");
    expect(claimIn(view, "ticker")).toBe("ov_line_an_2");
  });
});
