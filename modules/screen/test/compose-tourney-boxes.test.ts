/**
 * The tournament's boxes for step 12 (#1495): heats' progress (D10), a box tied to one tournament
 * (D9), the standings' quiet "corrected" (E7), the countdown's game, cover and teams (L9, E9), and
 * a session cancelled or postponed struck through for a minute (E8).
 */
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return --
   a view-model is free-form. */
import { describe, expect, it } from "vitest";
import { withTenant } from "@lanstage/kit";
import type { TenantContext } from "@lanstage/kit";
import type { AgendaItem, ZoneFacts } from "../src/compose/widgets.js";
import { viewOf } from "../src/compose/widgets.js";
import { readTourney, tourneyChangeAt } from "../src/compose/tourney.js";
import { struckOfZone } from "../src/compose/tourney-boxes.js";
import type { TourneyFeed } from "../src/compose/tourney.js";
import { MemoryKv } from "../src/kv.js";

const NOW = new Date("2026-11-21T17:30:00Z");
const ago = (s: number) => new Date(NOW.getTime() - s * 1000).toISOString();
const ahead = (min: number) => new Date(NOW.getTime() + min * 60_000).toISOString();

function feed(over: Partial<TourneyFeed> = {}): TourneyFeed {
  return {
    phase: null,
    bracket: null,
    leaderboard: null,
    progress: null,
    finalists: null,
    changes_at: null,
    ...over,
  };
}

const item = (id: string, startsMin: number, session?: string): AgendaItem => ({
  id,
  title: `Item ${id}`,
  kind: "tournament",
  starts_at: ahead(startsMin),
  ends_at: null,
  delay_minutes: 0,
  location: null,
  visibility: "public",
  ...(session === undefined ? {} : { links: { tournament_session_id: session } }),
});

function facts(tourney: TourneyFeed | null, next: AgendaItem[] = []): ZoneFacts {
  return {
    now: NOW,
    timeZone: "Europe/Helsinki",
    origin: "https://demo.example",
    eventName: "Demo Event",
    logoUrl: null,
    agenda: { current: [], next },
    venue: null,
    ticker: { text: null, until: null, source: null },
    tourney,
  };
}

const HEATS = {
  mode: "heats",
  title: "Demo Cup",
  session: { id: "ts_2", name: "Space Duel Heat 2" },
  heat: 2,
  heats: 4,
  heats_done: 1,
  heats_live: 1,
  matches_done: 1,
  matches_total: 4,
  text: "Heat 2 of 4",
  line: "Heat 1 done · heat 2 live",
  final_at: "2026-11-21T20:30:00Z",
};

describe("heats' progress", () => {
  it("draws heats done and live, the stepped bar and the final's time in the event's zone", () => {
    expect(viewOf("tournament_progress", {}, facts(feed({ progress: HEATS })))).toMatchObject({
      text: "Heat 2 of 4",
      line: "Heat 1 done · heat 2 live",
      level: 3,
      final_text: "Final at 22:30",
      empty: false,
    });
  });

  it("steps the bar by heat: done, live and to come (drawing 06)", () => {
    const view = viewOf("tournament_progress", {}, facts(feed({ progress: HEATS })));
    expect(view).toMatchObject({ stepped: true, steps: [{ state: "done" }, { state: "live" }, { state: "next" }, { state: "next" }] }); // prettier-ignore
  });

  it("falls back to the plain bar with more heats than fit, and for a bracket", () => {
    const many = { ...HEATS, heats: 12, heats_done: 5, matches_done: 5, matches_total: 12 };
    const view = viewOf("tournament_progress", {}, facts(feed({ progress: many })));
    expect(view).toMatchObject({ level: 4 });
    expect(view.steps).toBeUndefined();
    const bracket = { mode: "bracket", title: "Cup", text: "Round 1 of 3", matches_done: 1, matches_total: 4 }; // prettier-ignore
    expect(viewOf("tournament_progress", {}, facts(feed({ progress: bracket }))).steps).toBeUndefined(); // prettier-ignore
  });

  it("names the final's day when it is not today (#1514)", () => {
    const later = { ...HEATS, final_at: "2026-11-22T20:30:00Z" };
    expect(viewOf("tournament_progress", {}, facts(feed({ progress: later }))).final_text).toBe("Final at Sun 22:30"); // prettier-ignore
  });

  it("names no final when none is planned", () => {
    const view = viewOf("tournament_progress", {}, facts(feed({ progress: { ...HEATS, final_at: null } }))); // prettier-ignore
    expect(view.final_text).toBeNull();
  });
});

describe("a box tied to one tournament", () => {
  const kids = {
    id: "tn_kids",
    name: "Kids Cup",
    leaderboard: { title: "Kids Cup standings", tournament_id: "tn_kids", rows: [{ rank: 1, name: "Ann", points: 9 }] }, // prettier-ignore
    bracket: null,
    progress: { ...HEATS, title: "Kids Cup" },
    finalists: null,
  };
  const fed = facts(
    feed({
      leaderboard: { title: "Demo Cup standings", tournament_id: "tn_demo", rows: [] },
      tournaments: [kids],
    }),
  );

  it("follows the most important tournament by default", () => {
    expect(viewOf("leaderboard", {}, fed)).toMatchObject({ title: "Demo Cup standings" });
  });

  it("shows its own tournament's boxes when tied to one", () => {
    const pin = { tournament_id: "tn_kids" };
    expect(viewOf("leaderboard", pin, fed)).toMatchObject({ title: "Kids Cup standings" });
    expect(viewOf("tournament_progress", pin, fed)).toMatchObject({ title: "Kids Cup", level: 3 }); // prettier-ignore
    expect(viewOf("bracket", pin, fed).empty).toBe(true);
  });

  it("is empty for a tournament that is gone, never another tournament's", () => {
    expect(viewOf("leaderboard", { tournament_id: "tn_gone" }, fed).empty).toBe(true);
  });
});

describe("a correction, quietly", () => {
  const lb = (at: string | null) =>
    facts(feed({ leaderboard: { title: "Demo Cup standings", rows: [], corrected_at: at } }));

  it("marks the standings corrected for 60 s, then not", () => {
    expect(viewOf("leaderboard", {}, lb(ago(20)))).toMatchObject({ corrected: true });
    expect(viewOf("leaderboard", {}, lb(ago(61))).corrected).toBeUndefined();
    expect(viewOf("leaderboard", {}, lb(null)).corrected).toBeUndefined();
  });

  it("builds the zone again when the mark ends", () => {
    expect(tourneyChangeAt(lb(ago(20)))).toBe(NOW.getTime() + 40_000);
    expect(tourneyChangeAt(lb(ago(61)))).toBeNull();
  });
});

describe("the countdown to a session", () => {
  const sessions = [
    { id: "ts_solo", tournament_id: "tn_demo", game: { id: "g_1", name: "Space Duel", art_url: "/files/demo/games/duel.webp" }, team_size: 1, players: 16, teams_left: 16 }, // prettier-ignore
    { id: "ts_team", tournament_id: "tn_demo", game: { id: null, name: "Tower Siege", art_url: null }, team_size: 2, players: 16, teams_left: 8 }, // prettier-ignore
  ];

  it("names the session's game with its cover and the players of a solo session", () => {
    const view = viewOf("countdown", {}, facts(feed({ sessions }), [item("a1", 20, "ts_solo")]));
    expect(view).toMatchObject({
      label: "Item a1",
      game: { id: "g_1", name: "Space Duel", cover_url: "/files/demo/games/duel.webp" },
      players: 16,
    });
    expect(view.teams_left).toBeUndefined();
  });

  it("names a team session's teams left, and a game with no art by name", () => {
    const view = viewOf("countdown", {}, facts(feed({ sessions }), [item("a2", 20, "ts_team")]));
    expect(view).toMatchObject({ game: { id: null, name: "Tower Siege", cover_url: null }, teams_left: 8 }); // prettier-ignore
    expect(view.players).toBeUndefined();
  });

  it("names no game for an item without a session", () => {
    expect(viewOf("countdown", {}, facts(feed({ sessions }), [item("a3", 20)])).game).toBeNull();
  });

  it("says the word after the count, one or many, in the event's language (#1648)", () => {
    const one = sessions.map((s) => ({ ...s, players: 1, teams_left: 1 }));
    const say = (list: typeof sessions, id: string, lang: "en" | "fi") =>
      viewOf("countdown", {}, { ...facts(feed({ sessions: list }), [item(id, 20, id)]), lang });
    expect(say(sessions, "ts_solo", "en")).toMatchObject({ players: 16, players_word: "players" });
    expect(say(one, "ts_solo", "en")).toMatchObject({ players: 1, players_word: "player" });
    expect(say(sessions, "ts_solo", "fi")).toMatchObject({ players_word: "pelaajaa" });
    expect(say(one, "ts_solo", "fi")).toMatchObject({ players_word: "pelaaja" });
    expect(say(sessions, "ts_team", "en")).toMatchObject({ teams_left: 8, teams_left_word: "teams left" }); // prettier-ignore
    expect(say(one, "ts_team", "en")).toMatchObject({ teams_left_word: "team left" });
    expect(say(sessions, "ts_team", "fi")).toMatchObject({
      teams_left_word: "joukkuetta jäljellä",
    });
    expect(say(one, "ts_team", "fi")).toMatchObject({ teams_left_word: "joukkue jäljellä" });
  });
});

describe("a session cancelled or postponed", () => {
  const struck = (at: string, state = "cancelled") => ({
    id: "ts_3",
    tournament_id: "tn_demo",
    name: "Space Duel Heat 3",
    game: { id: "g_1", name: "Space Duel" },
    state,
    at,
    starts_at: state === "cancelled" ? ahead(10) : ahead(60),
    was_starts_at: ahead(10),
  });
  const next = [item("a4", 40)];

  it("is struck through over the next one for a minute, then the next one alone", () => {
    const view = viewOf("countdown", {}, facts(feed({ struck: [struck(ago(20))] }), next));
    expect(view).toMatchObject({
      label: "Item a4",
      struck: { label: "Space Duel Heat 3", state: "cancelled", state_text: "cancelled" },
    });
    expect(viewOf("countdown", {}, facts(feed({ struck: [struck(ago(61))] }), next)).struck).toBeUndefined(); // prettier-ignore
  });

  it("names its own item's session when a delay struck several at once", () => {
    const own = { ...struck(ago(30), "postponed"), id: "ts_4", name: "Tower Siege Heat 4", was_starts_at: ahead(30), starts_at: ahead(60) }; // prettier-ignore
    const later = { ...struck(ago(29), "postponed"), id: "ts_5", name: "Tower Siege Heat 5", was_starts_at: ahead(35), starts_at: ahead(65) }; // prettier-ignore
    const view = viewOf("countdown", {}, facts(feed({ struck: [own, later] }), [item("a4", 60, "ts_4")])); // prettier-ignore
    expect(view.struck).toMatchObject({ label: "Tower Siege Heat 4", state: "postponed" });
  });

  it("says when a postponed session starts now", () => {
    const view = viewOf("countdown", {}, facts(feed({ struck: [struck(ago(5), "postponed")] }), next)); // prettier-ignore
    expect(view.struck).toMatchObject({ state: "postponed", state_text: "postponed to 20:30" });
  });

  it("strikes the row through in now and next", () => {
    const view = viewOf("agenda_now", {}, facts(feed({ struck: [struck(ago(20))] }), next));
    expect((view.items as any[]).map((r) => [r.name, r.state])).toEqual([
      ["Space Duel Heat 3", "cancelled"],
      ["Item a4", "next"],
    ]);
  });

  it("strikes no row for a session cancelled after the zone's next one", () => {
    const far = { ...struck(ago(20)), id: "ts_9", name: "Space Duel Final", was_starts_at: ahead(3 * 24 * 60) }; // prettier-ignore
    const view = viewOf("agenda_now", {}, facts(feed({ struck: [far] }), next));
    expect((view.items as any[]).map((r) => r.name)).toEqual(["Item a4"]);
  });

  it("keeps only the struck sessions this zone's run of show could have shown", () => {
    const at = ago(20);
    const of = (id: string) => ({ ...struck(at), id });
    const cancelled = (session: string, zone: string | null, visibility = "public"): AgendaItem => ({ ...item(session, 10, session), status: "cancelled", zone, visibility }); // prettier-ignore
    const all = [cancelled("ts_main", "main"), cancelled("ts_none", null), cancelled("ts_side", "side"), cancelled("ts_crew", "main", "crew")]; // prettier-ignore
    const read = feed({ struck: ["ts_main", "ts_none", "ts_side", "ts_crew", "ts_off"].map(of) });
    expect(struckOfZone(read, all, "main")?.struck?.map((x) => x.id)).toEqual(["ts_main", "ts_none", "ts_off"]); // prettier-ignore
    expect(struckOfZone(read, null, "main")).toBe(read);
    expect(struckOfZone(null, all, "main")).toBeNull();
  });

  it("builds the zone again when the minute ends", () => {
    expect(tourneyChangeAt(facts(feed({ struck: [struck(ago(20))] }), next))).toBe(NOW.getTime() + 40_000); // prettier-ignore
  });
});

describe("a catalogue game's cover", () => {
  const ctx = { tenant_id: "alpha", flags: {} } as unknown as TenantContext;
  const cover = { url: "/files/alpha/games/duel-cover.webp", width: 920, height: 430 };
  const entries = [
    { id: "g_1", name: "Space Duel", status: "active", cover_url: "/files/alpha/games/duel.png", art: { icon: null, cover } }, // prettier-ignore
  ];
  const session = { id: "ts_1", name: "Space Duel Heat 1", game: { id: "g_1", name: "Space Duel", art_url: null } }; // prettier-ignore
  const own = { id: "g_9", name: "Off Catalogue", art_url: "/api/tournament/art/x.webp" };
  const answer = feed({
    phase: { kind: "live", hype: "live", purpose: "tournament_session", session },
    sessions: [
      { id: "ts_1", game: session.game },
      { id: "ts_2", game: own },
    ],
  });

  it("fills the catalogue's cover where the tournament sends none, keeping a session's own", async () => {
    const sources = {
      tournamentScreen: () => Promise.resolve(answer),
      gamesEntries: () => Promise.resolve(entries),
    };
    const kv = new MemoryKv(() => NOW.getTime());
    const read = await withTenant("alpha", () => readTourney(sources, ctx, kv, NOW.getTime()));
    expect((read?.phase?.session.game as any).art_url).toBe(cover.url);
    expect((read?.sessions as any[]).map((s) => s.game.art_url)).toEqual([cover.url, own.art_url]); // prettier-ignore
    // The picture's own width, so a large hero never stretches a small cover (L3, card_art).
    expect((read?.sessions as any[]).map((s) => s.game.cover_width)).toEqual([920, undefined]);
    expect(read?.phase?.session.game).toMatchObject({ cover_width: 920 });
    const countdown = viewOf("countdown", {}, facts(read, [item("a1", 30, "ts_1")]));
    expect(countdown.game).toMatchObject({ cover_url: cover.url, cover_width: 920 });
  });

  it("leaves the read as it is without the games module", async () => {
    const sources = { tournamentScreen: () => Promise.resolve(answer) };
    expect(await readTourney(sources, ctx, new MemoryKv(() => 0), NOW.getTime())).toBe(answer);
  });
});
