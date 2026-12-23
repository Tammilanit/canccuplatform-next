/**
 * A box tied to one tournament (#1495, D9) beside another tournament's claim: one place at a time
 * (#787 D7) leaves out only what repeats the claim, so tournament A's live bracket never empties
 * or skips a box tied to tournament B, while the default boxes and a box tied to A still give way.
 */
import { describe, expect, it } from "vitest";
import type { RegionView } from "../src/compose/build.js";
import type { Props } from "../src/compose/layouts.js";
import { placeClaims } from "../src/compose/claims.js";
import { tourneyClaim } from "../src/compose/tourney.js";
import type { TourneyFeed } from "../src/compose/tourney.js";
import { viewOf } from "../src/compose/widgets.js";
import type { ZoneFacts } from "../src/compose/widgets.js";

const NOW = new Date("2026-11-21T17:30:00Z");
const progress = (title: string) => ({ mode: "heats", title, text: "Heat 2 of 4", matches_done: 1, matches_total: 4 }); // prettier-ignore
const FEED: TourneyFeed = {
  phase: {
    kind: "live",
    hype: "live",
    purpose: "tournament_session",
    session: { id: "ts_1", name: "Demo Game 5v5", game: { id: "g_1", name: "Demo Game" }, starts_at: "2026-11-21T17:00:00Z", is_final: false, tournament: { id: "tn_demo", name: "Demo Cup" } }, // prettier-ignore
    mode: "bracket",
    round: 1,
    rounds: 2,
    matches: [],
    not_in_voice: [],
  },
  bracket: null,
  leaderboard: null,
  progress: progress("Demo Cup"),
  finalists: null,
  tournaments: [
    { id: "tn_demo", name: "Demo Cup", leaderboard: null, bracket: null, progress: progress("Demo Cup"), finalists: null }, // prettier-ignore
    { id: "tn_kids", name: "Kids Cup", leaderboard: null, bracket: null, progress: progress("Kids Cup"), finalists: null }, // prettier-ignore
  ],
  changes_at: null,
};
const facts: ZoneFacts = {
  now: NOW,
  timeZone: "Europe/Helsinki",
  origin: "https://demo.example",
  eventName: "Demo Event",
  logoUrl: null,
  agenda: { current: [], next: [] },
  venue: null,
  ticker: { text: null, until: null, source: null },
  tourney: FEED,
};

const box = (id: string, role: RegionView["role"], props: Props): RegionView => ({
  id,
  role,
  area: { column: 1, row: 1, columns: 1, rows: 1 },
  layer: 0,
  rotation: "sequence",
  order: [0],
  indicator: "line",
  cycle_started_at: "2026-11-21T17:00:00.000Z",
  idle: "logo",
  idle_view: null,
  widgets: [{ widget: "tournament_progress", template: null, embed: null, dwell_seconds: 45, stale_after_seconds: null, view: viewOf("tournament_progress", props, facts) }], // prettier-ignore
  claim: null,
});

describe("a tied box beside another tournament's claim", () => {
  const claim = tourneyClaim(facts);
  const regions = [
    box("hero", "hero", {}),
    box("rail", "rail", {}),
    box("kids", "venue_rail", { tournament_id: "tn_kids" }),
    box("demo", "venue_rail", { tournament_id: "tn_demo" }),
  ];

  it("names the claim's tournament and the tied box's own", () => {
    expect(claim?.covers_tournament).toBe("tn_demo");
    expect(regions[2]?.widgets[0]?.view).toMatchObject({ title: "Kids Cup", tournament_id: "tn_kids" }); // prettier-ignore
  });

  it("keeps the box tied to another tournament drawn and in its turns", () => {
    if (claim === null) throw new Error("no claim");
    const placed = placeClaims(regions, [{ ...claim, regions: ["hero", "rail"] }]);
    const out = Object.fromEntries(placed.regions.map((r) => [r.id, { empty: r.widgets[0]?.view.empty, order: r.order }])); // prettier-ignore
    expect(out.kids).toEqual({ empty: false, order: [0] });
    expect(out.rail).toEqual({ empty: true, order: [] });
    expect(out.demo).toEqual({ empty: true, order: [] });
  });
});
