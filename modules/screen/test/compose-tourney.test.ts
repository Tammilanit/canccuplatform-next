/**
 * The tournament on the screens (#948): its phase becomes Screen's own hero claim, only for a
 * tournament session, and its read feeds `bracket`, `leaderboard`, `tournament_progress` and
 * `finalist_cards`.
 */
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call --
   a claim's content is the template's free-form view-model. */
import { describe, expect, it, vi } from "vitest";
import type { TenantContext } from "@canccu/kit";
import type { BuildInput } from "../src/compose/build.js";
import type { ZoneFacts } from "../src/compose/widgets.js";
import { viewOf } from "../src/compose/widgets.js";
import { placeZone } from "../src/compose/zone-claims.js";
import {
  readTourney,
  tourneyChangeAt,
  tourneyClaim,
  tourneyFields,
  withTourney,
} from "../src/compose/tourney.js";
import type { TourneyFeed } from "../src/compose/tourney.js";

const NOW = new Date("2026-11-21T17:30:00Z");
const SESSION = {
  id: "ts_1",
  name: "Demo Game 5v5",
  game: { id: "g_1", name: "Demo Game" },
  starts_at: "2026-11-21T17:00:00Z",
  is_final: false,
  tournament: { id: "t_1", name: "Demo Cup" },
};
const MATCHES = [
  { label: "Semi 1", round: 1, state: "scored", winner: "Red", teams: [{ name: "Red" }, { name: "Blue" }] }, // prettier-ignore
  { label: "Semi 2", round: 1, state: "playing", winner: null, teams: [{ name: "Gold" }, { name: "Grey" }] }, // prettier-ignore
  { label: "Final", round: 2, state: "waiting", winner: null, teams: [] },
];

function feed(phase: Record<string, unknown> | null, over: Partial<TourneyFeed> = {}): TourneyFeed {
  return {
    phase:
      phase === null
        ? null
        : { kind: "live", hype: "live", purpose: "tournament_session", session: SESSION, ...phase },
    bracket: null,
    leaderboard: null,
    progress: null,
    finalists: null,
    changes_at: null,
    ...over,
  };
}

function facts(tourney: TourneyFeed | null): ZoneFacts {
  return {
    now: NOW,
    timeZone: "Europe/Helsinki",
    origin: "https://demo.example",
    eventName: "Demo Event",
    logoUrl: null,
    agenda: { current: [], next: [] },
    venue: null,
    ticker: { text: null, until: null, source: null },
    tourney,
  };
}

const live = feed({ mode: "bracket", round: 1, rounds: 2, matches: MATCHES, not_in_voice: [] });

describe("the tournament's hero claim", () => {
  it("draws a tournament session's phase as Screen's own claim on the hero", () => {
    const claim = tourneyClaim(facts(live));
    expect(claim).toMatchObject({
      id: "tournament:ts_1:live",
      rank: 50,
      template: "tournament",
      regions: ["hero", "rail"],
      starts_at: SESSION.starts_at,
      source_module: "tournament",
      covers: ["bracket", "tournament_progress"],
    });
    const content = claim?.content as Record<string, any>;
    expect(content.kicker).toBe("Live now");
    expect(content.title).toBe("Demo Game 5v5");
    expect(content.game_name).toBe("Demo Game");
    expect(content.live.bracket).toBe(true);
    expect(content.live.columns.map((r: { label: string }) => r.label)).toEqual(["Round 1", "Round 2"]); // prettier-ignore
    expect(content.live.columns[0].matches[0].teams).toEqual([
      { name: "Red", won: "won" },
      { name: "Blue", won: "lost" },
    ]);
    expect(content.purpose).toBeUndefined();
  });

  it("never draws a mini tournament's phase, nor anything without a phase", () => {
    const mini = feed({ purpose: "mini_tournament", mode: "match", match: {} });
    expect(tourneyClaim(facts(mini))).toBeNull();
    expect(tourneyClaim(facts(feed(null)))).toBeNull();
    expect(tourneyClaim(facts(null))).toBeNull();
    expect(withTourney([], facts(mini))).toEqual([]);
  });

  it("takes the hero of the zone and leaves the bracket it covers out of the other boxes", () => {
    const input: Omit<BuildInput, "showcase"> = {
      zone: {
        key: "main",
        layoutId: "pulse",
        regions: { venue_rail: { widgets: [{ widget: "bracket" }] } },
      },
      windowLayoutId: null,
      themeLayouts: [],
      portrait: false,
      facts: facts({ ...live, bracket: { title: "Demo Game 5v5", matches: MATCHES } }),
    };
    const view = placeZone(input, withTourney([], input.facts), true);
    expect(view.placed.find((p) => p.override_id === "tournament:ts_1:live")?.role).toBe("hero");
    const rail = view.regions.find((r) => r.id === "venue_rail");
    expect(rail?.widgets.map((w) => [w.widget, w.view.empty])).toEqual([["bracket", true]]);
    expect(rail?.order).toEqual([]);
  });

  it("puts the sign-up QR on the last call and says how many are still missing", () => {
    const call = feed({ kind: "last_call", hype: "building", join_path: "/tournament/", closes_at: "x" }); // prettier-ignore
    const content = tourneyClaim(facts(call))?.content as Record<string, any>;
    expect(content.qr).toMatchObject({ url: "https://demo.example/tournament/", label: "Sign up" });
    expect(content.last_call.closes_at).toBe("x");
    const lobby = feed({
      kind: "lobby",
      hype: "building",
      missing: [{ name: "Ann" }],
      present: [],
    });
    const room = tourneyClaim(facts(lobby))?.content as Record<string, any>;
    expect(room.lobby.waiting).toEqual({ count: 1 });
    expect(room.qr).toBeNull();
  });

  it("keeps a finalist's badges to the one row a card has: the first three", () => {
    const badges = ["MVP", "5 podiums", "Streak", "First win"].map((text) => ({ text }));
    const intro = feed({ kind: "finalists", hype: "building", cards: [{ name: "Ann", badges }] });
    const content = tourneyClaim(facts(intro))?.content as Record<string, any>;
    expect(content.finalists.cards[0].badges).toEqual(badges.slice(0, 3));
    const widget = facts(feed(null, { finalists: { title: "The finalists", cards: [{ name: "Ann", badges }] } })); // prettier-ignore
    expect((tourneyFields("finalist_cards", widget)?.cards as any)[0].badges).toHaveLength(3);
  });

  it("draws the cut in the race and says how far the closest two are from the final", () => {
    const rows = [
      { rank: 1, name: "Ann", points: 30, in_final: true },
      { rank: 2, name: "Bo", points: 22, in_final: false, points_to_cut: 1 },
      { rank: 3, name: "Cy", points: 18, in_final: false, points_to_cut: 5 },
      { rank: 4, name: "Di", points: 9, in_final: false, points_to_cut: 14 },
    ];
    const race = feed({ kind: "race", hype: "building", final_size: 1, rows });
    const content = tourneyClaim(facts(race))?.content as Record<string, any>;
    const drawn = content.race.rows as Record<string, unknown>[];
    expect(drawn.map((r) => [r.zone, r.needs_text ?? null])).toEqual([
      ["in", null],
      ["cut", "1 point from the final"],
      ["out", "5 points from the final"],
      ["out", null],
    ]);
  });
});

describe("the tournament's widgets", () => {
  const fed = facts(
    feed(null, {
      bracket: { title: "Demo Game 5v5", matches: MATCHES },
      leaderboard: { title: "Demo Cup standings", rows: [{ rank: 1, name: "Ann", points: 30 }] },
      progress: { text: "Round 1 of 2 · 1 of 3 matches done", matches_done: 1, matches_total: 3 },
      finalists: { title: "The finalists", cards: [{ name: "Ann" }] },
      changes_at: "2026-11-21T18:00:00Z",
    }),
  );

  it("feeds the bracket by round, the leaderboard, the progress and the finalists", () => {
    expect((tourneyFields("bracket", fed)?.columns as unknown[]).length).toBe(2);
    expect(viewOf("leaderboard", {}, fed)).toMatchObject({ title: "Demo Cup standings" });
    expect(viewOf("tournament_progress", {}, fed)).toMatchObject({ level: 3 });
    expect(viewOf("finalist_cards", {}, fed)).toMatchObject({ cards: [{ name: "Ann" }] });
    expect(tourneyFields("clock", fed)).toBeUndefined();
  });

  it("has nothing to show without the tournament's read", () => {
    for (const type of ["bracket", "leaderboard", "tournament_progress", "finalist_cards"])
      expect(viewOf(type, {}, facts(null)).empty).toBe(true);
  });

  it("builds the zone again when the read says its answer changes by the clock", () => {
    expect(tourneyChangeAt(fed)).toBe(Date.parse("2026-11-21T18:00:00Z"));
    expect(tourneyChangeAt(facts(null))).toBeNull();
  });
});

describe("reading the tournament", () => {
  const ctx = (flags: Record<string, unknown>) => ({ tenant_id: "t1", flags }) as unknown as TenantContext; // prettier-ignore

  it("reads while the tournament is on, and not at all once it is turned off", async () => {
    const tournamentScreen = vi.fn(() => Promise.resolve(live));
    expect(await readTourney({ tournamentScreen }, ctx({}))).toBe(live);
    expect(tournamentScreen).toHaveBeenCalledWith("t1");
    tournamentScreen.mockClear();
    expect(
      await readTourney({ tournamentScreen }, ctx({ "tournament.enabled": false })),
    ).toBeNull();
    expect(tournamentScreen).not.toHaveBeenCalled();
  });
});
