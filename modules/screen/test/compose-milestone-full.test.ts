/**
 * A reached milestone opens full screen (#1184, decision 5; frames r5-03, r5-04): for the event's
 * `milestone_full_seconds` (60 s by default) from when it was reached, then down to its card in its
 * box for the rest of its 5 minutes. Under a higher full claim (a tournament's peak frame) it waits.
 */
import { describe, expect, it } from "vitest";
import { DEFAULT_HOLDS } from "../src/compose/arc.js";
import { milestoneClaim, milestoneTurn, withMilestone } from "../src/compose/milestone-full.js";
import { milestoneView } from "../src/compose/milestones.js";
import { viewOf } from "../src/compose/widgets.js";
import type { ZoneFacts } from "../src/compose/widgets.js";

const REACHED = Date.parse("2026-12-11T21:07:00Z");
const at = (s: number) => new Date(REACHED + s * 1000);

const facts = (s: number, over: Partial<ZoneFacts> = {}): ZoneFacts => ({
  now: at(s),
  timeZone: "Europe/Helsinki",
  origin: "https://demo.example",
  eventName: "Demo Event",
  logoUrl: null,
  agenda: { current: [], next: [] },
  venue: null,
  ticker: { text: null, until: null, source: null },
  milestone: milestoneView([{ kind: "hours", value: 1000, reached_at: REACHED }], at(s).getTime()).view, // prettier-ignore
  holds: DEFAULT_HOLDS,
  ...over,
});

describe("the milestone's full screen", () => {
  it("holds the full screen for 60 s from when it was reached, the ticker kept", () => {
    const claim = milestoneClaim(facts(10));
    expect(claim).toMatchObject({
      id: "milestone:hours:1000",
      template: "milestone",
      regions: ["full"],
      keep_ticker: true,
      starts_at: at(0).toISOString(),
      covers: ["milestone"],
    });
    expect(claim?.rank).toBeLessThan(70);
    expect(claim?.content).toMatchObject({
      value_text: "1,000",
      full: { kicker: "New record", label: "hours played together", reached_text: "reached 23:07" },
      drain: { at: at(60).toISOString(), end: at(120).toISOString(), stage: "hold" },
      fx: { kinds: "fireworks-confetti-sparkles", from: at(0).toISOString() },
    });
    expect(claim?.content.full).toMatchObject({ tiles: [{ value: "2,500 h", label: "the next mark" }] }); // prettier-ignore
    // It covers the header, so it draws the date and the clock itself, top right (#1240, r5-03).
    expect(claim?.content.head_clock).toBe(true);
  });

  it("then returns to its box: no claim, and the zone is built again at the turn", () => {
    expect(milestoneTurn(facts(10))).toBe(at(60).getTime());
    expect(milestoneClaim(facts(60))).toBeNull();
    expect(milestoneTurn(facts(60))).toBeNull();
    expect(withMilestone([], facts(60))).toEqual([]);
    expect(withMilestone([], facts(59))).toHaveLength(1);
  });

  it("follows the setting; 0 goes straight to its box", () => {
    const short = { ...DEFAULT_HOLDS, milestoneMs: 30_000 };
    expect(milestoneClaim(facts(29, { holds: short }))).not.toBeNull();
    expect(milestoneClaim(facts(30, { holds: short }))).toBeNull();
    expect(milestoneClaim(facts(0, { holds: { ...DEFAULT_HOLDS, milestoneMs: 0 } }))).toBeNull();
  });

  it("names how many are online now when the zone counts them", () => {
    const claim = milestoneClaim(facts(5, { stats: { online: 218 } }));
    expect(claim?.content.full).toMatchObject({ tiles: [{ value: "218", label: "online now" }, { value: "2,500 h", label: "the next mark" }] }); // prettier-ignore
  });

  it("leaves out the online count while the bot's presence counts are late (#1514)", () => {
    const late = { botLate: { presence: { as_of: at(-180).getTime(), state: "late" as const } } };
    const claim = milestoneClaim(facts(5, { stats: { online: 218 }, ...late }));
    expect(claim?.content.full).toMatchObject({ tiles: [{ value: "2,500 h", label: "the next mark" }] }); // prettier-ignore
    // A late voice count is not the online count's.
    const voice = { botLate: { voice: { as_of: at(-180).getTime(), state: "late" as const } } };
    const kept = milestoneClaim(facts(5, { stats: { online: 218 }, ...voice }));
    expect(kept?.content.full).toMatchObject({
      tiles: [{ value: "218", label: "online now" }, {}],
    });
  });

  it("draws the frame's three facts and the line since the doors opened (r5-03)", () => {
    // The bot's statistics reset (the doors) and its top game, as content.ts adds them.
    const m = { ...facts(0).milestone, since: "2026-12-11T14:00:00Z", top_game: { name: "Demo Game", hours: 412 } }; // prettier-ignore
    const claim = milestoneClaim(facts(5, { milestone: m, stats: { online: 218 } }));
    expect(claim?.content.full).toMatchObject({
      reached_text: "since the doors opened Fri 16:00 · reached 23:07",
      tiles: [
        { value: "412 h", label: "Demo Game, the most" },
        { value: "218", label: "online now" },
        { value: "2,500 h", label: "the next mark" },
      ],
    });
  });

  it("names the top game alone when its hours since the doors are unknown (#1242)", () => {
    const m = { ...facts(0).milestone, top_game: { name: "Demo Game", hours: null } };
    const claim = milestoneClaim(facts(5, { milestone: m, stats: { online: 218 } }));
    expect(claim?.content.full).toMatchObject({
      tiles: [
        { value: "Demo Game", label: "the most played" },
        { value: "218", label: "online now" },
        { value: "2,500 h", label: "the next mark" },
      ],
    });
  });

  it("names people in voice under the number, full screen (#1497)", () => {
    const m = milestoneView([{ kind: "in_voice", value: 30, reached_at: REACHED }], at(5).getTime()).view; // prettier-ignore
    const claim = milestoneClaim(facts(5, { milestone: m }));
    expect(claim).toMatchObject({ id: "milestone:in_voice:30" });
    expect(claim?.content.full).toMatchObject({ label: "in voice at once", tiles: [{ value: "50", label: "the next mark" }] }); // prettier-ignore
  });

  it("names the game under a game's number, full screen, as its card does (#1497)", () => {
    const m = milestoneView([{ kind: "game", value: 20, subject: "Demo Racer", reached_at: REACHED }], at(5).getTime()).view; // prettier-ignore
    expect(m).toMatchObject({ label: "of us in Demo Racer" });
    const claim = milestoneClaim(facts(5, { milestone: m }));
    expect(claim).toMatchObject({ id: "milestone:game:20" });
    expect(claim?.content.full).toMatchObject({ label: "of us in Demo Racer", tiles: [{ value: "30", label: "the next mark" }] }); // prettier-ignore
  });

  it("in its box: the reached line and a bar draining over the rest of its 5 minutes (r5-04)", () => {
    const m = { ...facts(0).milestone, since: "2026-12-11T14:00:00Z" };
    const box = viewOf("milestone", {}, facts(120, { milestone: m }));
    expect(box).toMatchObject({
      reached_text: "reached 23:07 · since the doors",
      drain: { at: at(300).toISOString(), end: at(540).toISOString(), stage: "hold" },
    });
    // While the full screen holds, the box draws no bar of its own.
    expect(viewOf("milestone", {}, facts(10, { milestone: m }))).toMatchObject({ drain: null });
  });
});
