/**
 * The tournament on the screens (#948): its phase becomes Screen's own hero claim, only for a
 * tournament session, and its read feeds `bracket`, `leaderboard`, `tournament_progress` and
 * `finalist_cards`.
 */
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-assignment --
   a claim's content is the template's free-form view-model. */
import { describe, expect, it, vi } from "vitest";
import type { TenantContext } from "@lanstage/kit";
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
  it("draws a tournament session's phase as Screen's own claim on the whole stage", () => {
    const claim = tourneyClaim(facts(live));
    expect(claim).toMatchObject({
      id: "tournament:ts_1:live",
      kind: "takeover",
      // The tournament's window (#1089): above Moments' stories and announcements.
      rank: 85,
      template: "tournament",
      // The whole stage above the ticker, the header kept; the hero where a higher claim holds a box.
      regions: ["full", "hero", "rail"],
      keep_ticker: true,
      keep_header: true,
      starts_at: SESSION.starts_at,
      source_module: "tournament",
      covers: ["bracket", "tournament_progress"],
    });
    const content = claim?.content as Record<string, any>;
    expect(content.kicker).toBe("Live");
    expect(content.title).toBe("Demo Game 5v5");
    expect(content.game_name).toBe("Demo Game");
    expect(content.live.bracket).toBe(true);
    // Without the final's card from the read, every round is a column.
    expect(content.live.columns.map((r: { label: string }) => r.label)).toEqual(["Round 1", "Round 2"]); // prettier-ignore
    expect(content.live.columns[0].matches[0].teams).toEqual([
      { name: "Red", won: "won" },
      { name: "Blue", won: "lost" },
    ]);
    expect(content.purpose).toBeUndefined();
  });

  it("leaves the heats' progress in its box while a heat is live (#1495)", () => {
    const heat = feed({ mode: "match", match: { label: "Heat 2" }, not_in_voice: [] });
    expect(tourneyClaim(facts(heat))?.covers).toEqual(["bracket"]);
  });

  it("never draws a mini tournament's phase, nor anything without a phase", () => {
    const mini = feed({ purpose: "mini_tournament", mode: "match", match: {} });
    expect(tourneyClaim(facts(mini))).toBeNull();
    expect(tourneyClaim(facts(feed(null)))).toBeNull();
    expect(tourneyClaim(facts(null))).toBeNull();
    expect(withTourney([], facts(mini))).toEqual([]);
  });

  it("takes the whole stage between the header and the ticker, and covers the bracket elsewhere", () => {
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
    // Pulse's hero is its main box: the story plays there (#1089, r2-10d); Dashboard's is small.
    expect(view.placed.find((p) => p.override_id === "tournament:ts_1:live")?.role).toBe("hero");
    const dash = { ...input, zone: { ...input.zone, layoutId: "dashboard" } };
    const whole = placeZone(dash, withTourney([], input.facts), true);
    expect(whole.placed.find((p) => p.override_id === "tournament:ts_1:live")?.role).toBe("full");
    const full = whole.regions.find((r) => r.id === "_full");
    // The header is row 1 and the ticker row 12: the stage is rows 2 to 11.
    expect(full?.area).toEqual({ column: 1, row: 2, columns: 12, rows: 10 });
    expect(full?.claim).toMatchObject({ keep_ticker: true, keep_header: true, hidden: false });
    const rail = view.regions.find((r) => r.id === "venue_rail");
    expect(rail?.widgets.map((w) => [w.widget, w.view.empty])).toEqual([["bracket", true]]);
    expect(rail?.order).toEqual([]);
  });

  it("keeps a portrait screen's two-row header and its ticker, and steps down under a higher claim", () => {
    const input: Omit<BuildInput, "showcase"> = {
      zone: { key: "main", layoutId: "pulse_portrait", regions: {} },
      windowLayoutId: null,
      themeLayouts: [],
      portrait: true,
      facts: facts(live),
    };
    const own = withTourney([], input.facts);
    const tall = placeZone(input, own, true);
    expect(tall.regions.find((r) => r.id === "_full")?.area).toEqual({ column: 1, row: 3, columns: 6, rows: 13 }); // prettier-ignore
    const spot = { ...(own[0] as (typeof own)[number]), id: "spot", rank: 90, kind: "block" as const, regions: ["hero"], keep_ticker: false, keep_header: false }; // prettier-ignore
    const under = placeZone({ ...input, portrait: false, zone: { ...input.zone, layoutId: "pulse" } }, [spot, ...own], true); // prettier-ignore
    expect(under.placed.find((p) => p.override_id === "tournament:ts_1:live")?.role).toBe("rail");
  });

  it("puts the sign-up QR on the last call and says how many are still missing", () => {
    const call = feed({ kind: "last_call", hype: "building", join_path: "/tournament/", closes_at: "x" }); // prettier-ignore
    const content = tourneyClaim(facts(call))?.content as Record<string, any>;
    expect(content.qr).toMatchObject({ url: "https://demo.example/tournament/", label: "Scan to sign up" }); // prettier-ignore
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
    // Each bar in 5 % steps of the leader's points; the avatar's initial.
    expect(drawn.map((r) => [r.zone, r.bar, r.initial])).toEqual([
      ["in", 20, "A"],
      ["cut", 15, "B"],
      ["out", 12, "C"],
      ["out", 6, "D"],
    ]);
    expect(content.race.cut_label).toBe("The cut · top 1");
    expect(content.race.callout).toBe("Bo needs 1 point to take 1st");
  });

  it("fills the lobby's bar and counts down to the teams", () => {
    const lobby = feed({ kind: "lobby", present: [{ name: "A" }, { name: "B" }, { name: "C" }], missing: [{ name: "D" }] }); // prettier-ignore
    const own = (tourneyClaim(facts(lobby))?.content as Record<string, any>).lobby;
    expect(own.here).toEqual({ count: 3, of: 4 });
    expect(own.bar).toBe(15);
    expect(own.teams_at).toBe(SESSION.starts_at);
    const call = feed({ kind: "last_call", closes_at: "x", registered_count: 14, places: 20 });
    expect((tourneyClaim(facts(call))?.content as Record<string, any>).last_call.bar).toBe(14);
  });

  it("colours each team and steps the live bracket's rounds, the final with its best of and time", () => {
    const teams = feed({ kind: "teams", teams: [{ name: "A" }, { name: "B" }, { name: "C" }, { name: "D" }, { name: "E" }] }); // prettier-ignore
    const drawn = (tourneyClaim(facts(teams))?.content as Record<string, any>).teams.teams;
    expect(drawn.map((t: { color: number }) => t.color)).toEqual([1, 2, 3, 4, 5]);
    const bracket = feed({ mode: "bracket", round: 2, rounds: 3, matches: [
      { label: "M1", round: 1, state: "scored", live: false, winner: "Red", teams: [{ name: "Red", score: 2 }, { name: "Blue", score: 1 }] },
      { label: "M2", round: 2, state: "playing", live: true, winner: null, teams: [{ name: "Red", score: 0 }, { name: "Gold", score: 1 }] },
      { label: "The final", round: 3, state: "waiting", live: false, winner: null, teams: [] },
    ], final: { best_of: 3, at: "2026-11-21T19:10:00Z" } }); // prettier-ignore
    const own = (tourneyClaim(facts(bracket))?.content as Record<string, any>).live;
    expect(own.steps.map((x: { state: string }) => x.state)).toEqual(["done", "now", "next"]);
    expect(own.columns.map((c: { label: string }) => c.label)).toEqual(["Round 1", "Round 2"]);
    expect(own.columns[1].matches[0]).toMatchObject({ live: true, teams: [{ name: "Red", score: 0 }, { name: "Gold", score: 1 }] }); // prettier-ignore
    // 19:10 UTC in Helsinki.
    expect(own.final).toMatchObject({ best_of: 3, best_of_text: "best of 3", at_text: "21:10", teams: [] }); // prettier-ignore
  });

  it("lists every match of the round being scored and the standings beside them", () => {
    const scoring = feed({ kind: "scoring", match: { label: "M1" }, matches: [
      { label: "M1", state: "scoring", sides: [{ name: "Team Alpha" }, { name: "Team Delta" }] },
      { label: "M2", state: "scored", sides: [{ name: "Team Bravo" }, { name: "Team Charlie" }] },
    ] }, { leaderboard: { rows: [{ rank: 1, name: "Kestrel", points: 11 }] } }); // prettier-ignore
    const own = (tourneyClaim(facts(scoring))?.content as Record<string, any>).scoring;
    expect(own.matches).toEqual([
      { text: "Team Alpha vs Team Delta", state: "scoring" },
      { text: "Team Bravo vs Team Charlie", state: "scored" },
    ]);
    expect(own.board.rows).toHaveLength(1);
  });

  it("carries the people's approved footage under the scores, only from the tournament's own files (#951)", () => {
    const shot = { id: "ft_1", kind: "clip", url: "/api/tournament/footage/ft_1/file", muted: false, volume: 0.3, name: "Nova", tagged: ["Kestrel", "Juno"], until: "2026-11-21T17:30:30Z" }; // prettier-ignore
    const scoring = feed({ kind: "scoring", match: { label: "M1" }, matches: [], footage: shot });
    const content = tourneyClaim(facts(scoring))?.content as Record<string, any>;
    expect(content.footage).toEqual({ kind: "clip", url: shot.url, muted: false, volume: 0.3 });
    expect(content.scoring.footage).toEqual({ by: "Clip sent by Nova, with Kestrel and Juno" });
    const elsewhere = feed({ kind: "scoring", matches: [], footage: { ...shot, url: "https://files.example/x.mp4" } }); // prettier-ignore
    const none = tourneyClaim(facts(elsewhere))?.content as Record<string, any>;
    expect(none.footage).toBeNull();
    expect(none.scoring.footage).toBeNull();
  });

  it("slams the match's winner with its players, the score and where it goes on (08t1)", () => {
    const reveal = feed({
      kind: "reveal",
      hype: "after",
      since: new Date(NOW.getTime() - 2000).toISOString(),
      sequence: [{ frame: "winner", seconds: 8 }],
      results: [
        { rank: 1, name: "Team Alpha", points: 3, members: [{ name: "Nova" }, { name: "Juno" }] },
        {
          rank: 2,
          name: "Team Delta",
          points: 2,
          members: [{ name: "Kestrel" }, { name: "Pike" }],
        },
      ],
      score: { winner: 13, other: 9 },
      advances_to: "the final",
      awards: [],
      moves: [],
    });
    const own = (tourneyClaim(facts(reveal))?.content as Record<string, any>).reveal;
    expect(own.frames[0].winner).toMatchObject({
      name: "Team Alpha",
      team: true,
      score: { winner: 13, other: 9 },
      members: [{ initial: "N" }, { initial: "J" }],
      others: [{ initial: "K" }, { initial: "P" }],
      line: { lead: null, strong: "Nova · Juno", to: "→ the final", tail: null },
    });
  });

  it("deals the finalists one card at a time, each saying its place in the deck and who is next", () => {
    const cards = ["Ann", "Bo", "Cy"].map((name) => ({ name, badges: [] }));
    const own = (tourneyClaim(facts(feed({ kind: "finalists", cards })))?.content as Record<string, any>).finalists; // prettier-ignore
    expect(own.cards.map((c: Record<string, unknown>) => [c.index, c.of, c.next])).toEqual([
      [1, 3, "Bo, Cy"],
      [2, 3, "Cy"],
      [3, 3, null],
    ]);
  });

  it("puts the finalists 2 to 4 beside the champion, in the frame's lines (r5-06)", () => {
    const podium = [{ place: "2nd", name: "Kestrel", initial: "K" }, { place: "3rd", name: "Juno", initial: "J" }]; // prettier-ignore
    const champ = feed({ kind: "champion", hype: "after", card: { name: "Nova", badges: [], points: 21 }, podium, played: 16 }); // prettier-ignore
    const own = (tourneyClaim(facts(champ))?.content as Record<string, any>).champion;
    expect(own.podium).toEqual(podium);
    expect(own).toMatchObject({
      cup_text: "Demo Cup · the final",
      won_text: "won the final · 21 pts",
      podium_text: "2nd Kestrel · 3rd Juno",
      played_text: "16 played the cup",
    });
    expect(own.card).toMatchObject({ name: "Nova", photo_url: null });
    const photo = feed({ kind: "champion", card: { name: "Nova" }, photo_url: "/api/tournament/photos/p1" }); // prettier-ignore
    expect((tourneyClaim(facts(photo))?.content as Record<string, any>).champion.card.photo_url).toBe("/api/tournament/photos/p1"); // prettier-ignore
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
