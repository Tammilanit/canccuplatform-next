/**
 * The tournament's English kept off a Finnish screen (#1606). The tournament sends each text a
 * screen shows in English and in parts beside it (contracts/tournament.md, The screens' read):
 * the standings' and finalists' heads, the player cards' badges and best place, a bracket's spots,
 * the progress, the stats and Next up's rows. The guard composes a Finnish event with every
 * tournament box, card, phase and reveal frame, from a read as the tournament writes it, and fails
 * on any of those English texts in what the screen is handed. #1648 adds the evening's stories and
 * a removed player ("Removed player", said as state.ts says it, removedIn).
 */
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return --
   a claim's content is the template's free-form view-model. */
import { describe, expect, it } from "vitest";
import type { Language } from "@lanstage/kit/i18n";
import type { ZoneFacts } from "../src/compose/widgets.js";
import { tourneyClaim, tourneyFields } from "../src/compose/tourney.js";
import { revealOwn } from "../src/compose/tourney-reveal.js";
import { removedIn } from "../src/compose/spoken.js";
import { SHOW_TYPES } from "../src/compose/show.js";

const NOW = new Date("2026-12-11T20:55:11Z");
const at = (min: number) => new Date(NOW.getTime() + min * 60_000).toISOString();
const CUP = { id: "t_1", name: "Demo Game Cup" };
const SESSION = { id: "ts_1", name: "Demo Arena 2v2", game: { id: "g_1", name: "Demo Arena" }, starts_at: at(5), is_final: false, tournament: CUP, team_size: 2, template: "double_elimination", places: 16, place: null, number: 3, of: 6, how_to_join: null }; // prettier-ignore

// As the tournament writes them (modules/tournament/src/player-card.ts, cardView).
const CARD = {
  name: "Nova",
  initial: "N",
  badges: [{ text: "Podium ×2", kind: "podium", n: 2 }, { text: "First win", kind: "first_win", n: 1 }, { text: "Win streak ×3", kind: "streak", n: 3 }], // prettier-ignore
  points: 16,
  best: { place: "1st", rank: 1, session: "Demo Arena 2v2" },
  photo_url: null,
};
const CARDS = [CARD, { ...CARD, name: "Pike", initial: "P", badges: [{ text: "Podium", kind: "podium", n: 1 }], best: { place: "2nd", rank: 2, session: "Demo Arena 2v2" } }]; // prettier-ignore
const LEADERBOARD = { title: "Demo Game Cup standings", cup: "Demo Game Cup", tournament_id: "t_1", rows: [{ rank: 1, name: "Nova", points: 16, is_finalist: true }, { rank: 2, name: "Pike", points: 14, is_finalist: false }, { rank: 3, name: "Removed player", points: 9, is_finalist: false }], corrected_at: null }; // prettier-ignore
const FINALISTS = { title: "The finalists", title_kind: "finalists", final: { id: "ts_9", name: "Demo Arena Final" }, cards: CARDS }; // prettier-ignore

// A bracket's matches (modules/tournament/src/screen-bracket.ts, matchParts and bracketSpot).
const SPOTS = [
  { label: "Round 2 · 1", round_side: "upper", round_place: "semi-final", match_number: 1 },
  { label: "Round 3 · 1", round_side: "lower", round_place: 2, match_number: null },
  { label: "Round 4", round_side: "third", round_place: "final", match_number: null },
  { label: "Round 5", round_side: "final", round_place: "final", match_number: null },
  { label: "Round 6", round_side: "final", round_place: "second", match_number: null },
  { label: "Round 1 · 2", round_side: "single", round_place: 1, match_number: 2 },
  { label: "Heat", round_side: "heat", round_place: null, match_number: null },
];
const sides = [{ name: "Team Aurora" }, { name: "Team Boreal" }];
const MATCHES = SPOTS.map((s, i) => ({ ...s, round: i + 1, state: i === 0 ? "playing" : "waiting", live: i === 0, winner: null, teams: sides, sides })); // prettier-ignore
const BRACKET = { title: "Demo Arena 2v2", session: { id: "ts_1", game_name: "Demo Arena", status: "running" }, matches: MATCHES }; // prettier-ignore
const PROGRESS = { mode: "bracket", title: "Demo Game Cup", session: { id: "ts_1", name: "Demo Arena 2v2" }, round: 2, rounds: 3, matches_done: 3, matches_total: 6, text: "Round 2 of 3 · 3 of 6 matches done" }; // prettier-ignore
const HEATS = { mode: "heats", title: "Demo Game Cup", session: { id: "ts_2", name: "Demo Kart" }, heat: 3, heats: 6, heats_done: 2, heats_live: 1, matches_done: 2, matches_total: 6, text: "Heat 3 of 6", line: "2 heats done · heat 3 live", final_at: at(120) }; // prettier-ignore

// Next up's rows (modules/tournament/src/screen-window.ts, nextUp).
const NEXT_UP = [
  { at: at(30), approx: true, title: "Round 2 · 1", line: "Team Aurora vs Team Boreal", sides: ["Team Aurora", "Team Boreal"], where: "Demo Arena 2v2", note: "this session", kind: "match", round_side: "upper", round_place: "semi-final", match_number: 1 }, // prettier-ignore
  { at: at(60), approx: false, title: "Demo Kart", line: "9 of 16 signed up", where: "Demo Kart", note: "next session", kind: "session", signed: 9, places: 16 }, // prettier-ignore
  { at: at(120), approx: false, title: "Demo Arena Final", line: "top 4 of the standings", where: "Demo Game Cup", note: "the final", kind: "final", final_size: 4 }, // prettier-ignore
];
const POINTS = { ranks: [3, 2], rest: 1, no_show: 0 };

// The evening's stories (modules/tournament/src/show.ts), the parts beside the English (#1648).
const STORIES = {
  spotlights: { title: "Spotlight", cards: [{ ...CARD, points: 1, headline: "2 wins in a row", headline_kind: "wins", headline_n: 2 }, { ...CARD, headline: "First win ever", headline_kind: "first_win", headline_n: null }] }, // prettier-ignore
  stat_highlights: { title: "Tonight's numbers", cards: ["kills", "score", "assists", "deaths"].map((stat) => ({ stat, title: `Most ${stat} tonight`, name: "Nova", initial: "N", value: 1, text: `1 ${stat}`, session: "Demo Arena 2v2" })) }, // prettier-ignore
  rivalry: { title: "Rivalry", a: { name: "Nova", initial: "N", wins: 2 }, b: { name: "Pike", initial: "P", wins: 1 }, played: 3, text: "2–1 tonight" }, // prettier-ignore
  climber: { title: "Biggest climber", name: "Pike", initial: "P", before: 9, after: 4, delta: 5, points: 9, text: "9th → 4th tonight" }, // prettier-ignore
  recap: { title: "Recap", session: { id: "ts_1", name: "Demo Arena 2v2" }, winner: "Nova", podium: [{ place: "1st", rank: 1, name: "Nova", initial: "N", points: 3 }], awards: [{ text: "MVP · Nova +2" }], stat: { text: "Most kills: Nova · 24", kind: "kills", name: "Nova", value: 24 } }, // prettier-ignore
  best_moments: { title: "Best moments", photo_url: null, moments: [{ kind: "winner", kicker: "Demo Arena 2v2", headline: "Nova takes 1st", name: "Nova", initial: "N" }, { kind: "stat", stat: "kills", value: 24, kicker: "Demo Arena 2v2", headline: "24 kills", name: "Nova", initial: "N" }] }, // prettier-ignore
};

// The reveal of a bracket match and a heat's, with every frame and the recap.
const STANDINGS = { final_size: 2, final_at: at(120), tie: null, more: 0, rows: [{ rank: 1, name: "Nova", points: 16, before: 2, gained: 3, awards: [] }, { rank: 2, name: "Pike", points: 14, before: 3, gained: 2, awards: [] }, { rank: 3, name: "Juno", points: 12, before: 1, gained: 0, awards: [] }] }; // prettier-ignore
const RESULTS = ["Nova", "Pike", "Kestrel", "Juno", "Wren"].map((name, i) => ({ rank: i + 1, name, points: [3, 2, 1][i] ?? 1, points_placing: [3, 2, 1][i] ?? 1, members: [] })); // prettier-ignore
const REVEAL = {
  sequence: [{ frame: "winner", seconds: 6 }, { frame: "places", seconds: 10 }, { frame: "awards", seconds: 10 }, { frame: "standings", seconds: 15 }], // prettier-ignore
  results: RESULTS,
  awards: [{ name: "Pike", award: "MVP", points: 1, icon: "star", reason: null, stat: "24 kills", stat_kind: "kills", stat_value: 24 }], // prettier-ignore
  score: { winner: 2, other: 1 },
  round_name: "Upper semi-final",
  match_name: "Match 1",
  advances_to: "the final",
  drops_to: "the lower bracket",
  round_side: "upper",
  round_place: "semi-final",
  match_number: 1,
  advances_side: "final",
  advances_place: "final",
  drops_to_lower: true,
  standings: STANDINGS,
  recap: { stat: { label: "Most kills", kind: "kills", name: "Nova", value: 24 }, clip: { url: "/api/tournament/footage/ft_1/file", name: "Juno", muted: true } }, // prettier-ignore
};
const SCORE_REVEAL = { ...REVEAL, awards: [{ ...REVEAL.awards[0], stat: "9,120 score", stat_kind: "score", stat_value: 9120 }], recap: { stat: { label: "Top score", kind: "score", name: "Nova", value: 9120 }, clip: null } }; // prettier-ignore

/** Each phase as the tournament sends it, with what its kind needs. */
const PHASES: [string, Record<string, unknown>][] = [
  ["last_call", { closes_at: at(3), registered_count: 9, places: 16, already_in: [{ name: "Nova" }], points: POINTS, join_path: "/tournament/" }], // prettier-ignore
  ["teams", { teams: [{ name: "Team Aurora", members: [{ name: "Nova", standing: "1st · 12 pts", standing_rank: 1, standing_points: 12 }, { name: "Removed player", standing: null }] }], first_match_at: at(10) }], // prettier-ignore
  ["called", { matches: MATCHES.slice(0, 1), starts_at: at(4) }],
  ["called", { matches: MATCHES.slice(-1), starts_at: at(4) }],
  ["live", { mode: "bracket", round: 2, rounds: 3, matches: MATCHES, final: { best_of: 3, at: at(120) }, called: [{ ...MATCHES[0], teams: [{ name: "Team Aurora", room: null, members: [] }] }], next_up: NEXT_UP, points: POINTS }], // prettier-ignore
  ["live", { mode: "match", now_playing: { started_at: at(-5), ends_at: at(10), heat_minutes: 15, players: [{ name: "Pike", standing: "3rd · 13 pts", standing_rank: 3, standing_points: 13 }] }, race: { final_size: 4, rows: [{ name: "Nova", points: 12, in_final: true, rank: 1 }, { name: "Juno", points: 8, in_final: false, rank: 5, points_to_cut: 2 }] }, next_up: NEXT_UP, points: POINTS }], // prettier-ignore
  ["scoring", { match: null, matches: MATCHES.slice(0, 2), standings: null }],
  ["scoring", { match: MATCHES.at(-1), matches: MATCHES.slice(-1), standings: null }],
  ["finalists", { cards: CARDS, card_seconds: 10 }],
  ["champion", { card: CARD, podium: [{ place: "2nd", rank: 2, name: "Pike" }, { place: "3rd", rank: 3, name: "Juno" }], played: 24 }], // prettier-ignore
];

const facts = (lang: Language, tourney: Record<string, unknown> = {}, now = NOW): ZoneFacts => ({
  now,
  timeZone: "Europe/Helsinki",
  origin: "https://demo.example",
  eventName: "Demo Event",
  lang,
  logoUrl: null,
  agenda: { current: [], next: [] },
  venue: null,
  ticker: { text: null, until: null, source: null },
  tourney: removedIn({ phase: null, bracket: BRACKET, leaderboard: LEADERBOARD, progress: PROGRESS, finalists: FINALISTS, changes_at: null, ...STORIES, ...tourney }, lang), // prettier-ignore
});

const phase = (kind: string, fields: Record<string, unknown>, lang: Language) =>
  tourneyClaim(facts(lang, { phase: { kind, hype: "live", purpose: "tournament_session", session: SESSION, since: null, ...fields } }))?.content; // prettier-ignore

/** Everything a Finnish event composes of the tournament: its boxes, phases and reveal frames. */
function composed(lang: Language): unknown[] {
  const boxes = ["bracket", "leaderboard", "tournament_progress", "finalist_cards", ...SHOW_TYPES].map((t) => tourneyFields(t, facts(lang))); // prettier-ignore
  const heats = tourneyFields("tournament_progress", facts(lang, { progress: HEATS }));
  const phases = PHASES.map(([kind, fields]) => phase(kind, fields, lang));
  const since = NOW.toISOString();
  const reveals = [REVEAL, SCORE_REVEAL].flatMap((r) => [
    revealOwn(r, SESSION, since, facts(lang)),
    revealOwn(r, SESSION, since, facts(lang, {}, new Date(NOW.getTime() + 60_000))),
  ]);
  return [...boxes, heats, ...phases, ...reveals];
}

/** The tournament's English texts (screen-*.ts, player-card.ts and the matches module's labels). */
const ENGLISH: RegExp[] = [
  /\bstandings\b/, /\bThe finalists\b/, /\bPodium\b/, /\bFirst win\b/, /\bWin streak\b/,
  /\b\d+(?:st|nd|rd|th)\b/, /\bRound \d/, /\bMatch \d/, /\bHeat \d/, /\bheats? done\b/,
  /\bHeat\b/,
  /\bmatches done\b/, /\bMost kills\b/, /\bTop score\b/, /\bkills\b/, /\bThird place\b/,
  /\bGrand final\b/, /\bSecond final\b/, /\b[Ss]emi-final\b/, /\b[Uu]pper\b/, /\b[Ll]ower\b/,
  /\bthe final\b/, /\bsigned up\b/, /\bthis session\b/, /\bnext session\b/, /\bpts\b/, / vs /,
  // The evening's stories and a removed player (#1648).
  /\bSpotlight\b/, /\b[Tt]onight\b/, /\bRivalry\b/, /\bclimber\b/, /\bRecap\b/, /\bBest moments\b/,
  /\bin a row\b/, /\bever\b/, /\btakes\b/, /\b(?:score|assists?|deaths?)\b/, /\bRemoved player\b/, /\bseason points?\b/,
]; // prettier-ignore

/**
 * What rides along and is never drawn: a frame's `kind` and `look` (class names), the parts, the
 * tournament's own English beside them (an award's `stat` text, drawn as its `reason`), and the
 * phase's read as it came (`live.matches`, the called `matches`, the scoring's `match`, the
 * champion's `podium`), which the templates draw only as the composed pages, columns, frames,
 * states and lines (templates-window.ts, templates-teams.ts, templates-tourney.ts).
 */
const NOT_DRAWN = new Set(["kind", "look", "round_name", "match_name", "advances_to", "drops_to", "round_side", "round_place", "advances_side", "advances_place", "headline_kind"]); // prettier-ignore
const RAW =
  /\.live\.(?:matches|called|next_up|now_playing)$|\.called\.matches$|\.scoring\.match$|\.champion\.podium$/;

/** Every drawn text in `v` with its path, the read's undrawn English left out. */
function texts(v: unknown, path = ""): [string, string][] {
  if (typeof v === "string") return [[path, v]];
  if (RAW.test(path)) return [];
  if (Array.isArray(v)) return v.flatMap((x, i) => texts(x, `${path}[${String(i)}]`));
  if (v === null || typeof v !== "object") return [];
  const drawn = ([k, x]: [string, unknown]) => !NOT_DRAWN.has(k) && !(k === "stat" && typeof x === "string"); // prettier-ignore
  return Object.entries(v).flatMap(([k, x]) => (drawn([k, x]) ? texts(x, `${path}.${k}`) : []));
}

describe("the tournament's English on a Finnish screen", () => {
  it("never reaches a box, a card, a phase or a reveal frame of a Finnish event", () => {
    const english = texts(composed("fi")).filter(([, t]) => ENGLISH.some((re) => re.test(t)));
    expect(english).toEqual([]);
  });

  it("is what an English event's screens say (the guard catches what it looks for)", () => {
    const said = texts(composed("en")).map(([, t]) => t);
    for (const re of [
      /\bstandings\b/,
      /\bThe finalists\b/,
      /\bPodium ×2\b/,
      /\bFirst win\b/,
      /\bWin streak ×3\b/,
      /\b1st\b/,
      /\bMatch 1\b/,
      /\bMost kills\b/,
      /\bThird place\b/,
      /\bGrand final\b/,
    ])
      // prettier-ignore
      expect(said.some((t) => re.test(t)), String(re)).toBe(true);
  });
});

describe("the standings, the finalists and the player cards in Finnish (#1606)", () => {
  it("heads the standings box with the cup's name", () => {
    expect(tourneyFields("leaderboard", facts("fi"))).toMatchObject({ title: "Demo Game Cup: tilanne" }); // prettier-ignore
    expect(tourneyFields("leaderboard", facts("en"))).toMatchObject({ title: "Demo Game Cup standings" }); // prettier-ignore
    // A read without the cup's name keeps its own title.
    const old = { ...LEADERBOARD, cup: undefined, title: "Old Cup standings" };
    expect(tourneyFields("leaderboard", facts("fi", { leaderboard: old }))).toMatchObject({ title: "Old Cup standings" }); // prettier-ignore
  });

  it("heads the finalist cards and says each card's badges and best place", () => {
    const fi = tourneyFields("finalist_cards", facts("fi")) as any;
    expect(fi.title).toBe("Finalistit");
    expect(fi.cards[0].badges.map((b: any) => b.text)).toEqual(["Palkintopalli ×2", "Ensimmäinen voitto", "Voittoputki ×3"]); // prettier-ignore
    expect(fi.cards[0].best).toEqual({ place: "1.", rank: 1, session: "Demo Arena 2v2" });
    expect(fi.cards[1].badges.map((b: any) => b.text)).toEqual(["Palkintopalli"]);
    const en = tourneyFields("finalist_cards", facts("en")) as any;
    expect(en.title).toBe("The finalists");
    expect(en.cards[0].badges.map((b: any) => b.text)).toEqual(["Podium ×2", "First win", "Win streak ×3"]); // prettier-ignore
    expect(en.cards[1].best.place).toBe("2nd");
    // A read without the parts keeps its own texts.
    const old = { ...FINALISTS, title_kind: undefined, cards: [{ ...CARD, badges: [{ text: "Podium" }], best: { place: "1st", session: "X" } }] }; // prettier-ignore
    const kept = tourneyFields("finalist_cards", facts("fi", { finalists: old })) as any;
    expect([kept.title, kept.cards[0].badges[0].text, kept.cards[0].best.place]).toEqual(["The finalists", "Podium", "1st"]); // prettier-ignore
  });

  it("says the finalists phase's cards and the champion's card", () => {
    const finalists = phase("finalists", { cards: CARDS, card_seconds: 10 }, "fi") as any;
    expect(finalists.finalists.cards[0]).toMatchObject({ best: { place: "1." }, badges: [{ text: "Palkintopalli ×2" }, { text: "Ensimmäinen voitto" }, { text: "Voittoputki ×3" }] }); // prettier-ignore
    const champion = phase("champion", { card: CARD, podium: [], played: 24 }, "fi") as any;
    expect(champion.champion.card).toMatchObject({ best: { place: "1." }, badges: [{ text: "Palkintopalli ×2" }, { text: "Ensimmäinen voitto" }, { text: "Voittoputki ×3" }] }); // prettier-ignore
    const en = phase("champion", { card: CARD, podium: [], played: 24 }, "en") as any;
    expect(en.champion.card).toMatchObject({ best: { place: "1st" }, badges: [{ text: "Podium ×2" }, { text: "First win" }, { text: "Win streak ×3" }] }); // prettier-ignore
  });
});
