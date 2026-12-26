/**
 * The tournament's screens in the event's language (#1606): the window's head and phases, the
 * live cycle, the reveal's frames and the standings say Finnish words, places and times, while
 * the names (the cup, the session, the players, the awards) stay as the crew wrote them.
 */
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-return --
   a claim's content is the template's free-form view-model. */
import { describe, expect, it } from "vitest";
import type { ZoneFacts } from "../src/compose/widgets.js";
import { tourneyClaim } from "../src/compose/tourney.js";
import { place } from "../src/compose/tourney-window.js";
import { matchName, placeIn, stageName } from "../src/compose/tourney-words.js";
import { boardView, revealOwn } from "../src/compose/tourney-reveal.js";
import { progressView } from "../src/compose/tourney-boxes.js";
import { words } from "../src/compose/words.js";

const NOW = new Date("2026-12-11T20:55:11Z");
const SESSION: Record<string, unknown> = {
  id: "ts_1",
  name: "Demo Game Warm-up",
  game: { id: "g_1", name: "Demo Game" },
  starts_at: "2026-12-11T21:00:00Z",
  is_final: false,
  tournament: { id: "t_1", name: "Demo Game Cup" },
  team_size: 1,
  template: "heat",
  places: 16,
  place: null,
  number: 3,
  of: 6,
  how_to_join: null,
};

const facts = (over: Partial<ZoneFacts> = {}): ZoneFacts => ({
  now: NOW,
  timeZone: "Europe/Helsinki",
  origin: "https://demo.example",
  eventName: "Demo Event",
  lang: "fi",
  logoUrl: null,
  agenda: { current: [], next: [] },
  venue: null,
  ticker: { text: null, until: null, source: null },
  ...over,
});

function content(kind: string, fields: Record<string, unknown>, session = SESSION): any {
  const phase = { kind, hype: "live", purpose: "tournament_session", session, since: null, ...fields }; // prettier-ignore
  const tourney = { phase, bracket: null, leaderboard: null, progress: null, finalists: null, changes_at: null }; // prettier-ignore
  return tourneyClaim(facts({ tourney }))?.content;
}

const POINTS = { ranks: [3, 2], rest: 1, no_show: 0 };

describe("the tournament's window in Finnish", () => {
  it("says a place the Finnish way", () => {
    expect(placeIn(1, "fi")).toBe("1.");
    expect(placeIn(21, "fi")).toBe("21.");
    expect(place(21)).toBe("21st");
  });

  it("heads the last call and says its places, who is in, the points and the QR", () => {
    const c = content("last_call", { closes_at: "2026-12-11T20:58:00Z", registered_count: 9, places: 16, already_in: [{ name: "Nova" }], points: POINTS, join_path: "/tournament/" }); // prettier-ignore
    expect(c).toMatchObject({ kicker: "Viimeinen tilaisuus", over_text: "Demo Game Cup · Peli 3/6 · Yksinpelierä", heading: "Demo Game Warm-up" }); // prettier-ignore
    expect(c.last_call).toMatchObject({ line: "Yksinpelierä · enintään 16 pelaajaa · alkaa klo 23.00", closes_text: "22.58", left_text: "7/16 paikkaa jäljellä", points_text: "1. 3 · 2. 2 · osallistuminen 1" }); // prettier-ignore
    expect(c.qr).toMatchObject({ label: "Skannaa ja ilmoittaudu", hub: "Pelaa" });
  });

  it("says the called match's steps and the head's times", () => {
    const c = content("called", { matches: [], starts_at: "2026-12-11T21:24:00Z" });
    expect(c.kicker).toBe("Ottelu kutsuttu");
    expect(c.head_when).toEqual({ label: "Alkaa", text: "23.24", at: "2026-12-11T21:24:00Z" });
    expect(c.called.steps).toMatchObject([
      { text: "Liity joukkueesi puhekanavalle", hint: "kanava näkyy ottelukortissasi" },
      { text: "Avaa Demo Game", hint: "säännöt tapahtuman sivuilla" },
      { text: "Ole lobbyssa klo 23.24 mennessä", hint: "tapahtuman tiimi aloittaa ottelun" },
    ]);
    const teams = content("teams", { teams: [], first_match_at: "2026-12-11T21:20:00Z" });
    expect(teams.head_when).toMatchObject({ label: "Ensimmäinen ottelu", text: "23.20" });
  });

  it("says the live cycle's pages, the heat and the race's tip", () => {
    const race = { final_size: 4, rows: [{ name: "Nova", points: 12, in_final: true, rank: 1 }, { name: "Juno", points: 8, in_final: false, rank: 5, points_to_cut: 2 }] }; // prettier-ignore
    const now = { started_at: "2026-12-11T20:50:00Z", ends_at: "2026-12-11T21:05:00Z", heat_minutes: 15, players: [{ name: "Pike" }] }; // prettier-ignore
    const next_up = [{ name: "Final", at: "2026-12-11T22:00:00Z", approx: false }];
    const c = content("live", { mode: "match", now_playing: now, race, next_up, points: POINTS }).live; // prettier-ignore
    const pages = c.cycle.map((p: any) => p.footer);
    expect(pages).toEqual([
      "1 / 3 · Pelataan nyt",
      "2 / 3 · Taistelu finaalipaikoista",
      "3 / 3 · Seuraavaksi",
    ]);
    const [playing, standing, next] = c.cycle;
    expect(playing.now).toMatchObject({ over_text: "Demo Game Cup · Yksinpelierä · 1 mukana", ends_text: "noin 15 min · päättyy ≈ 23.05", stake_text: "1. +3 · 2. +2 · osallistuminen +1" }); // prettier-ignore
    expect(standing.race).toMatchObject({ cut_label: "Finaaliraja · 4 parasta", over_text: "Demo Game Cup · 2/6 pelin jälkeen · 4 parasta pelaa finaalissa" }); // prettier-ignore
    expect(standing.race.tip).toMatchObject({ points_text: "2 pistettä", goal: "4. sijalle", left_text: "4 peliä jäljellä" }); // prettier-ignore
    expect(next.next.over_text).toBe("Demo Game Cup tänään");
  });

  it("says the final's best of with its number, as Finnish words it", () => {
    const finalOf = (best_of: number, lang: "fi" | "en" = "fi") => {
      const matches = [{ label: "Final", round: 2, state: "waiting", live: false, winner: null, teams: [] }]; // prettier-ignore
      const phase = { kind: "live", hype: "live", purpose: "tournament_session", session: SESSION, since: null, mode: "bracket", round: 1, rounds: 2, matches, final: { best_of, at: "2026-12-11T22:00:00Z" } }; // prettier-ignore
      const tourney = { phase, bracket: null, leaderboard: null, progress: null, finalists: null, changes_at: null }; // prettier-ignore
      return (tourneyClaim(facts({ tourney, lang }))?.content as any).live.final
        .best_of_text as string;
    };
    expect([1, 3, 5, 7, 9].map((n) => finalOf(n))).toEqual(["yksi erä", "paras kolmesta", "paras viidestä", "paras seitsemästä", "paras 9:stä"]); // prettier-ignore
    expect([1, 3].map((n) => finalOf(n, "en"))).toEqual(["best of 1", "best of 3"]);
  });

  it("tells the last call's final stretch from its start by its kicker", () => {
    const say = words("fi");
    expect(say("tourney.kicker.last_call")).toBe("Viimeinen tilaisuus");
    expect(say("tourney.last_chance")).toBe("Ehdit vielä mukaan");
  });

  it("writes Next up's notes and lines from each row's kind and counts", () => {
    const at = "2026-12-11T22:00:00Z";
    const next_up = [
      { at, approx: true, title: "Upper semi-final 1", line: "Team Delta vs Winner M1", sides: ["Team Delta", "Winner M1"], where: "Demo Arena", note: "this session", kind: "match" }, // prettier-ignore
      { at, approx: false, title: "Demo Kart", line: "12 of 16 signed up", where: "Demo Kart", note: "next session", kind: "session", signed: 12, places: 16 }, // prettier-ignore
      { at, approx: false, title: "Demo Kart 2", line: "3 signed up", where: "Demo Kart", note: "next session", kind: "session", signed: 3, places: null }, // prettier-ignore
      { at, approx: false, title: "Demo Kart 3", line: "1 signed up", where: "Demo Kart", note: "next session", kind: "session", signed: 1, places: null }, // prettier-ignore
      { at, approx: false, title: "The cup final", line: "top 8 of the standings", where: "Demo Game Cup", note: "the final", kind: "final", final_size: 8 }, // prettier-ignore
    ];
    const rowsIn = (lang: "fi" | "en") => {
      const phase = { kind: "live", hype: "live", purpose: "tournament_session", session: SESSION, since: null, mode: "match", now_playing: null, race: null, next_up, points: POINTS }; // prettier-ignore
      const tourney = { phase, bracket: null, leaderboard: null, progress: null, finalists: null, changes_at: null }; // prettier-ignore
      const c = tourneyClaim(facts({ lang, tourney }))?.content as any;
      return c.live.cycle.find((p: any) => p.next !== undefined).next.rows.map((r: any) => [r.note, r.line]); // prettier-ignore
    };
    expect(rowsIn("fi")).toEqual([
      ["tämä peli", "Team Delta – Winner M1"],
      ["seuraava turnauspeli", "12/16 ilmoittautunut"],
      ["seuraava turnauspeli", "3 ilmoittautunutta"],
      ["seuraava turnauspeli", "1 ilmoittautunut"],
      ["finaali", "turnauksen 8 parasta"],
    ]);
    expect(rowsIn("en")).toEqual(next_up.map((r) => [r.note, r.line]));
  });

  it("writes a player's cup standing from its rank and points, on the teams and in the heat", () => {
    const member = { name: "Kestrel", standing: "3rd · 13 pts", standing_rank: 3, standing_points: 13, voice: "in" }; // prettier-ignore
    const none = { name: "Pike", standing: null, standing_rank: null, standing_points: null, voice: null }; // prettier-ignore
    const teams = content("teams", { teams: [{ name: "Team Alpha", members: [member, none] }], first_match_at: null }); // prettier-ignore
    expect(teams.teams.teams[0].members.map((m: any) => m.standing)).toEqual(["3. · 13 p", null]);
    const now = { started_at: "2026-12-11T20:50:00Z", ends_at: null, heat_minutes: null, players: [member, { ...member, name: "Juno", standing_rank: 1, standing_points: 1 }, none] }; // prettier-ignore
    const c = content("live", { mode: "match", now_playing: now, race: null, next_up: [], points: POINTS }); // prettier-ignore
    expect(c.live.cycle[0].now.players.map((p: any) => p.standing)).toEqual(["turnauksessa 3. · 13 p", "turnauksessa 1. · 1 p", null]); // prettier-ignore
    const en = tourneyClaim(facts({ lang: "en", tourney: { phase: { kind: "live", hype: "live", purpose: "tournament_session", session: SESSION, since: null, mode: "match", now_playing: now, race: null, next_up: [], points: POINTS }, bracket: null, leaderboard: null, progress: null, finalists: null, changes_at: null } }))?.content as any; // prettier-ignore
    expect(en.live.cycle[0].now.players.map((p: any) => p.standing)).toEqual(["cup 3rd · 13 pts", "cup 1st · 1 pt", null]); // prettier-ignore
  });

  it("says the matches being scored", () => {
    const c = content("scoring", { matches: [{ label: "Ottelu 1", state: "scored", sides: [{ name: "A" }, { name: "B" }] }, { label: "Ottelu 2", state: "playing", sides: [] }] }); // prettier-ignore
    expect(c.kicker).toBe("Ottelu ohi");
    expect(c.scoring.states.map((s: any) => s.state_text)).toEqual(["valmis", "pisteytetään"]);
    // A match's sides with an en dash between them, as the hub's Finnish cards (#1606).
    expect(c.scoring.states.map((s: any) => s.text)).toEqual(["A – B", ""]);
    expect(c.scoring.matches.map((m: any) => m.text)).toEqual(["A – B", ""]);
  });

  it("says the champion's lines and the podium's places", () => {
    const podium = [{ place: "2nd", rank: 2, name: "Juno", initial: "J" }, { place: "3rd", rank: 3, name: "Pike", initial: "P" }]; // prettier-ignore
    const c = content("champion", { card: { name: "Nova", points: 16 }, podium, played: 24 });
    expect(c.kicker).toBe("Mestari");
    expect(c.champion).toMatchObject({ cup_text: "Demo Game Cup · finaali", won_text: "voitti finaalin · 16 p", played_text: "24 pelasi turnauksessa", podium_text: "2. Juno · 3. Pike" }); // prettier-ignore
    // A read without the rank keeps its own place.
    const old = content("champion", { card: { name: "Nova" }, podium: [{ place: "2nd", name: "Juno" }] }); // prettier-ignore
    expect(old.champion.podium_text).toBe("2nd Juno");
  });
});

describe("the tournament's progress box in Finnish", () => {
  const heats = (done: number, live: number, heat: number, lang: "fi" | "en" = "fi") =>
    progressView({ mode: "heats", heat, heats: 4, heats_done: done, heats_live: live, matches_done: done, matches_total: 4, text: "Heat", line: "line", final_at: null }, facts({ lang })); // prettier-ignore

  it("writes a bracket's rounds from its numbers", () => {
    const bracket = (lang: "fi" | "en") => progressView({ mode: "bracket", round: 3, rounds: 5, matches_done: 4, matches_total: 9, text: "Round 3 of 5 · 4 of 9 matches done" }, facts({ lang })); // prettier-ignore
    expect(bracket("fi")?.text).toBe("Kierros 3/5 · 4/9 ottelua pelattu");
    expect(bracket("en")?.text).toBe("Round 3 of 5 · 4 of 9 matches done");
  });

  it("writes a session's heats and its line from their numbers", () => {
    expect(heats(1, 1, 2)).toMatchObject({ text: "Erä 2/4", line: "Erä 1 pelattu · erä 2 käynnissä" }); // prettier-ignore
    expect(heats(2, 1, 3)?.line).toBe("2 erää pelattu · erä 3 käynnissä");
    expect(heats(0, 1, 1)?.line).toBe("Erä 1 käynnissä");
    expect(heats(1, 0, 2)?.line).toBe("1/4 erää pelattu");
    // English says what the tournament's own text says (contracts/tournament.md).
    expect(heats(1, 1, 2, "en")).toMatchObject({ text: "Heat 2 of 4", line: "Heat 1 done · heat 2 live" }); // prettier-ignore
    expect(heats(2, 1, 3, "en")?.line).toBe("2 heats done · heat 3 live");
    expect(heats(0, 1, 1, "en")?.line).toBe("Heat 1 live");
    expect(heats(1, 0, 2, "en")?.line).toBe("1 of 4 heats done");
  });

  it("keeps a read's own text without its numbers", () => {
    expect(progressView({ text: "Round 1 of 2", matches_done: 0, matches_total: 1 }, facts())?.text).toBe("Round 1 of 2"); // prettier-ignore
  });
});

describe("the reveal in Finnish", () => {
  const RESULTS = ["Nova", "Pike", "Kestrel", "Juno", "Wren"].map((name, i) => ({ rank: i + 1, name, points: [3, 2, 1][i] ?? 1, points_placing: [3, 2, 1][i] ?? 1, members: [] })); // prettier-ignore
  const STANDINGS = {
    final_size: 2,
    final_at: "2026-12-11T22:00:00Z",
    tie: null,
    more: 0,
    rows: [
      { rank: 1, name: "Nova", points: 16, before: 2, gained: 3, awards: [] },
      { rank: 2, name: "Pike", points: 14, before: 3, gained: 2, awards: [] },
      { rank: 3, name: "Juno", points: 12, before: 1, gained: 0, awards: [] },
    ],
  };
  const REVEAL = {
    sequence: [{ frame: "winner", seconds: 6 }, { frame: "places", seconds: 10 }, { frame: "awards", seconds: 10 }, { frame: "standings", seconds: 15 }], // prettier-ignore
    results: RESULTS,
    awards: [{ name: "Pike", award: "MVP", points: 1, icon: "star", reason: null, stat: null }],
    score: null,
    advances_to: null,
    standings: STANDINGS,
    recap: { stat: null, clip: { url: "/api/tournament/footage/ft_1/file", name: "Juno", muted: true } }, // prettier-ignore
  };
  const since = NOW.toISOString();

  it("says the winner, the podium, the award and the standings frame", () => {
    const frames = revealOwn(REVEAL, SESSION, since, facts()).frames as any[];
    const of = (kind: string) => frames.find((f) => f.kind === kind)?.[kind];
    expect(of("winner")).toMatchObject({ kicker: "Demo Game Warm-up · tulos", place_text: "1.", points_text: "+3 turnauspistettä", line: { lead: "sitten", strong: "2. Pike · 3. Kestrel", tail: "· ja 2 muuta osallistujaa" } }); // prettier-ignore
    expect(of("places")).toMatchObject({ took_part: { label: "Osallistuivat, +1 kullekin" } });
    expect(of("places").steps[0]).toMatchObject({ place_text: "2.", points_text: "+2 p" });
    expect(of("awards")).toMatchObject({ kicker: "Demo Game Warm-up · palkinto", one: { points_text: "+1 piste" } }); // prettier-ignore
    expect(of("standings")).toMatchObject({ title: "Turnaus", final_text: "2 parasta pelaa finaalissa la 00.00" }); // prettier-ignore
    const matched = revealOwn({ ...REVEAL, match_name: "Ottelu 1" }, SESSION, since, facts()).frames as any[]; // prettier-ignore
    expect(matched.find((f) => f.kind === "standings")?.standings.sub).toBe("tilanne: Ottelu 1 · Pike: MVP-piste"); // prettier-ignore
  });

  it("says the moves across the cut and the standings' head", () => {
    const board = boardView({ ...STANDINGS, final_size: 2 }, facts()) as any;
    expect(board.final_text).toBe("2 parasta pelaa finaalissa la 00.00");
    const frames = revealOwn({ ...REVEAL, awards: [] }, SESSION, since, facts()).frames as any[];
    const standings = frames.find((f) => f.kind === "standings")?.standings;
    expect(standings.callout.text).toBe("Nova nousee kärkeen · Pike nousee 2 parhaan joukkoon · Juno putoaa finaalirajan alle"); // prettier-ignore
    expect(standings.sub).toBe("tilanne: Demo Game Warm-up · 2 parasta pelaa finaalissa la 00.00");
  });

  it("says why the last one in is ahead at the cut", () => {
    const tied = { ...STANDINGS, rows: [STANDINGS.rows[0], { ...STANDINGS.rows[1], points: 12 }, STANDINGS.rows[2]] }; // prettier-ignore
    const callout = (tie: string, tie_reason: string, lang: "fi" | "en" = "fi") => {
      const frames = revealOwn({ ...REVEAL, awards: [], standings: { ...tied, tie, tie_reason } }, SESSION, since, facts({ lang })).frames as any[]; // prettier-ignore
      return frames.find((f) => f.kind === "standings")?.standings.callout.text as string;
    };
    expect(callout("ahead on wins", "wins")).toContain(
      "tasan: Juno, 12 pistettä, edellä voitoissa",
    );
    expect(callout("ahead on sessions played", "played")).toContain(", edellä pelimäärässä");
    expect(callout("ahead on the tie-break game", "tie_break")).toContain(", edellä ratkaisupelissä"); // prettier-ignore
    expect(callout("level: the tie-break game decides", "undecided")).toContain("12 pistettä: ratkaisupeli ratkaisee"); // prettier-ignore
    expect(callout("ahead on wins", "wins", "en")).toContain(
      "level with Juno on 12, ahead on wins",
    );
    expect(callout("level: the tie-break game decides", "undecided", "en")).toContain("on 12: the tie-break game decides"); // prettier-ignore
  });

  it("says the recap's session and its best clip", () => {
    const later = facts({ now: new Date(NOW.getTime() + 60_000) });
    const own = revealOwn(REVEAL, SESSION, since, later) as any;
    const recap = own.pages[0].recap;
    expect(recap).toMatchObject({ over_text: "Demo Game Cup · peli 3/6", clip: { by: "Paras video · ilman ääntä · lähetti Juno" } }); // prettier-ignore
    expect(own.pages[1].board.cup).toBe("Demo Game Cup");
  });
});

// A bracket's rounds, matches and onward spots come as parts beside the tournament's English
// names (contracts/tournament.md): the screen words them in its language, one word per thing as
// the tournament's own pages and docs/i18n/glossary.md have them.
describe("a bracket's spots in Finnish", () => {
  const BRACKET_SESSION = { ...SESSION, template: "double_elimination" };
  const PARTS = { round_side: "upper", round_place: "semi-final", match_number: 2 };
  const ENGLISH = { label: "Round 2 · 2", round_name: "Upper semi-final", match_name: "Match 2" };
  const since = NOW.toISOString();
  const REVEAL = {
    sequence: [{ frame: "winner", seconds: 6 }, { frame: "awards", seconds: 6 }, { frame: "standings", seconds: 10 }], // prettier-ignore
    results: [{ rank: 1, name: "Nova", points: null, points_placing: null, members: [] }, { rank: 2, name: "Pike", points: null, points_placing: null, members: [] }], // prettier-ignore
    awards: [{ name: "Nova", award: "MVP", points: 1, icon: "star", reason: null, stat: "24 kills", stat_kind: "kills", stat_value: 24 }], // prettier-ignore
    score: { winner: 2, other: 1 },
    ...ENGLISH,
    advances_to: "upper final",
    drops_to: "the lower bracket",
    ...PARTS,
    advances_side: "upper",
    advances_place: "final",
    drops_to_lower: true,
    standings: { final_size: 2, final_at: null, tie: null, more: 0, rows: [{ rank: 1, name: "Nova", points: 3, before: 1, gained: 0, awards: [] }] }, // prettier-ignore
    recap: null,
  };
  const frames = (fields: Record<string, unknown>, lang: "fi" | "en" = "fi") => {
    const all = revealOwn(fields, BRACKET_SESSION, since, facts({ lang })).frames as any[];
    return (kind: string) => all.find((f) => f.kind === kind)?.[kind];
  };

  it("says a 1v1 bracket match's round, number, where its winner goes and who drops", () => {
    const fi = frames(REVEAL);
    expect(fi("winner").kicker).toBe("Demo Game Warm-up · Yläkaavion välierä · Ottelu 2");
    expect(fi("winner").line).toEqual({ lead: null, strong: "", to: "→ yläkaavion finaali", tail: "· Pike putoaa alakaavioon" }); // prettier-ignore
    expect(fi("awards")).toMatchObject({ kicker: "Demo Game Warm-up · Ottelu 2 · palkinto", one: { reason: "24 tappoa" } }); // prettier-ignore
    expect(fi("standings").sub).toBe("tilanne: Ottelu 2 · Nova: MVP-piste");
    const en = frames(REVEAL, "en");
    expect(en("winner").kicker).toBe("Demo Game Warm-up · Upper semi-final · Match 2");
    expect(en("winner").line).toEqual({ lead: null, strong: "", to: "→ upper final", tail: "· Pike drops to the lower bracket" }); // prettier-ignore
    expect(en("awards").one.reason).toBe("24 kills");
    expect(en("standings").sub).toBe("after match 2 · Nova's MVP point");
  });

  it("says the final as the final, the lone round's match by its round, and the third place", () => {
    const toFinal = { ...REVEAL, round_place: "final", match_number: null, advances_side: "final", advances_place: "final", drops_to_lower: true }; // prettier-ignore
    expect(frames(toFinal)("winner")).toMatchObject({ kicker: "Demo Game Warm-up · Yläkaavion finaali", line: { to: "→ finaali" } }); // prettier-ignore
    expect(frames(toFinal, "en")("winner").line.to).toBe("→ the final");
    const single = { ...REVEAL, round_side: "single", round_place: 1, match_number: 3, advances_side: "single", advances_place: "semi-final", drops_to_lower: false, drops_to: null }; // prettier-ignore
    expect(frames(single)("winner")).toMatchObject({ kicker: "Demo Game Warm-up · Kierros 1 · Ottelu 3", line: { to: "→ välierä", tail: null } }); // prettier-ignore
    expect(frames(single, "en")("winner").line.to).toBe("→ the semi-final");
    const third = { ...REVEAL, round_side: "third", round_place: "final", match_number: null, advances_side: null, advances_place: null, drops_to_lower: false, advances_to: null, drops_to: null }; // prettier-ignore
    expect(frames(third)("winner").kicker).toBe("Demo Game Warm-up · Pronssiottelu");
    expect(frames(third)("standings").sub).toBe("tilanne: Pronssiottelu · Nova: MVP-piste");
  });

  it("names every spot the tournament sends, as the tournament's English names them", () => {
    const spots: [string, unknown, string, string][] = [
      ["single", 2, "Kierros 2", "Round 2"],
      ["single", "semi-final", "Välierä", "Semi-final"],
      ["single", "final", "Finaali", "Final"],
      ["upper", 1, "Yläkaavion kierros 1", "Upper round 1"],
      ["upper", "semi-final", "Yläkaavion välierä", "Upper semi-final"],
      ["upper", "final", "Yläkaavion finaali", "Upper final"],
      ["lower", 3, "Alakaavion kierros 3", "Lower round 3"],
      ["lower", "final", "Alakaavion finaali", "Lower final"],
      ["third", "final", "Pronssiottelu", "Third place"],
      ["final", "final", "Suurfinaali", "Grand final"],
      ["final", "second", "Uusintafinaali", "Second final"],
    ];
    for (const [side, place, fi, en] of spots) {
      expect([stageName(side, place, words("fi")), stageName(side, place, words("en"))]).toEqual([fi, en]); // prettier-ignore
    }
    expect(stageName(null, null, words("fi"))).toBeNull();
    expect(matchName({ label: "Round 2 · 2", ...PARTS }, words("fi"))).toBe("Yläkaavion välierä · Ottelu 2"); // prettier-ignore
    expect(matchName({ label: "Grand final", round_side: "final", round_place: "final", match_number: null }, words("fi"))).toBe("Suurfinaali"); // prettier-ignore
    // A read without the parts (an older tournament, or a match its format lacks) keeps its label.
    expect(matchName({ label: "Round 2 · 2" }, words("fi"))).toBe("Round 2 · 2");
  });

  it("names the matches in the live bracket, the scoring list, a called match and Next up", () => {
    const match = { ...ENGLISH, ...PARTS, round: 2, state: "scored", live: false, winner: "Nova", teams: [{ name: "Nova" }, { name: "Pike" }], sides: [{ name: "Nova" }, { name: "Pike" }] }; // prettier-ignore
    const live = content("live", { mode: "bracket", round: 2, rounds: 3, matches: [match], final: null, next_up: [], points: POINTS }, BRACKET_SESSION).live; // prettier-ignore
    expect(live.columns[0].matches[0].label).toBe("Yläkaavion välierä · Ottelu 2");
    const scoring = content("scoring", { match: null, matches: [match], standings: null }, BRACKET_SESSION); // prettier-ignore
    expect(scoring.scoring.states[0].label).toBe("Yläkaavion välierä · Ottelu 2");
    const called = content("live", { mode: "bracket", round: 2, rounds: 3, matches: [], called: [{ ...match, teams: [{ name: "Nova", room: null, members: [] }] }], next_up: [], points: POINTS }, BRACKET_SESSION); // prettier-ignore
    expect(called.live.breaking.frames[0].matches[0].label).toBe("Yläkaavion välierä · Ottelu 2");
    const row = { at: "2026-12-11T21:30:00Z", approx: true, title: "Round 2 · 2", line: "Nova vs Pike", where: "Demo Game Warm-up", note: "this session", kind: "match", ...PARTS }; // prettier-ignore
    const next = content("live", { mode: "match", now_playing: null, race: null, next_up: [row], points: POINTS }, BRACKET_SESSION); // prettier-ignore
    const rows = next.live.cycle.find((p: any) => p.next !== undefined).next.rows;
    expect(rows[0]).toMatchObject({ title: "Yläkaavion välierä · Ottelu 2", note: "tämä peli" });
  });

  it("says the recap's best stat in the screen's language", () => {
    const recap = { ...REVEAL, sequence: [], results: [...REVEAL.results, { rank: 3, name: "Juno", points: 1, points_placing: 1, members: [] }], recap: { stat: { label: "Most kills", kind: "kills", name: "Nova", value: 24 }, clip: null } }; // prettier-ignore
    const own = revealOwn(recap, BRACKET_SESSION, since, facts()) as any;
    expect(own.pages[0].recap.stat).toEqual({ label: "Eniten tappoja", name: "Nova", value: 24 });
    const en = revealOwn(recap, BRACKET_SESSION, since, facts({ lang: "en" })) as any;
    expect(en.pages[0].recap.stat.label).toBe("Most kills");
  });
});
