/**
 * The crew spotlight's Screen choices (#1496, U9 A): a `top_games` or `today_numbers` claim from
 * Moments carries no content of its own; Screen fills it from its own reads at each compose, at
 * any day phase, keeping the claim's crew mark and QR.
 */
import { describe, expect, it } from "vitest";
import { overrideOf } from "../src/compose/claims.js";
import type { Override } from "../src/compose/claims.js";
import { claimShows, spotlightClaim, todayRead } from "../src/compose/spotlight-claim.js";
import type { ZoneFacts } from "../src/compose/widgets.js";

const NOW = "2026-03-14T18:00:00Z";
const facts = (extra: Partial<ZoneFacts>): ZoneFacts =>
  ({ now: new Date(NOW), timeZone: "UTC", origin: "https://demo.example", phase: "build_up", ...extra }) as unknown as ZoneFacts; // prettier-ignore

function claim(template: string): Override {
  const o = overrideOf({
    id: `spot:${template}`,
    kind: "block",
    zones: [],
    rank: 60,
    source: { module: "moments", event_id: null, ref: template },
    template,
    content: { from_crew: true },
    regions: ["hero", "rail"],
    starts_at: NOW,
    ends_at: null,
  });
  if (o === null) throw new Error("fixture does not parse");
  return o;
}

describe("the spotlight's Screen choices", () => {
  it("fills Today in numbers at any phase, keeping the crew mark", () => {
    const o = spotlightClaim(claim("today_numbers"), facts({ photosToday: 12, hoursPlayed: { hours: 40, window_hours: 96 } })); // prettier-ignore
    expect(o.content).toMatchObject({ from_crew: true, title: "Today in numbers", photos: 12, hours_played: 40 }); // prettier-ignore
    expect(o.content).not.toHaveProperty("empty");
  });

  it("fills Top games from the zone's read", () => {
    const topGames = { window_hours: 96, games: [{ game_id: "g_1", name: "Demo Game", rank: 1, hours: 12, level: 10 }] }; // prettier-ignore
    const o = spotlightClaim(claim("top_games"), facts({ topGames }));
    expect(o.content).toMatchObject({ from_crew: true, window_hours: 96, games: topGames.games });
  });

  it("keeps the claim as it is while the read has nothing, and leaves other claims alone", () => {
    const none = claim("top_games");
    expect(spotlightClaim(none, facts({ topGames: null })).content).toEqual({ from_crew: true });
    const card = claim("announcement");
    expect(spotlightClaim(card, facts({}))).toBe(card);
  });

  it("names a type a placed claim draws, so its sources are read", () => {
    const views = [{ regions: [{ claim: { template: "today_numbers" } }, { claim: null }] }];
    expect(claimShows(views, "today_numbers")).toBe(true);
    expect(claimShows(views, "top_games")).toBe(false);
  });

  it("reads Today in numbers' sources outside wind-down only while a placed claim draws it", () => {
    const placed = [{ regions: [{ claim: { template: "today_numbers" } }] }];
    const box = [{ regions: [{ claim: null }] }];
    expect(todayRead("build_up", placed)).toBe(true);
    expect(todayRead("build_up", box)).toBe(false);
    expect(todayRead("wind_down", box)).toBe(true);
  });
});
