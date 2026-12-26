/**
 * The tournament's window on the screens (#1089; contracts/tournament.md, The screens' read): what
 * the redesigned frames draw beyond the phase's own fields. The session's planned heat length and
 * its how-to-join line (two optional session fields), its place and its number in the cup; when
 * the phase began (the hottest phases hold the whole zone for their first minute); who is already
 * in at the last call; each player's cup standing and voice; the race's moves; what is next.
 * Pure, from the loaded sessions; screen-feed.ts puts them in place.
 */
import { timingOf } from "./timings.js";
import type { SqlClient } from "@lanstage/kit";
import type { StandingRow } from "./points.js";
import type { Loaded } from "./store.js";
import type { Person, RunMatch, RunView, SessionRow } from "./types.js";
import { int, nullableStr } from "./validate.js";
import type { Body } from "./validate.js";
import { sessionName } from "./views.js";
import type { Missing } from "./where-to-go.js";
import { matchParts } from "./screen-bracket.js";
import { place, roundAt } from "./screen-extras.js";

const MINUTE = 60_000;
/** The longest heat the set-up form takes, and the how-to-join line's length (one screen line). */
const HEAT_MAX = 600;
const JOIN_MAX = 120;
/** How many sign-ups the last call names (the rest is "+ N"), and next up's rows. */
const ALREADY_IN = 5;
const NEXT_ROWS = 5;

export interface ScreenFields {
  heat_minutes: number | null;
  how_to_join: string | null;
}

/** The two fields from a create or a change; a missing one keeps `kept`, null clears it. */
export function screenFieldsOf(b: Body, kept: ScreenFields | null = null): ScreenFields {
  const heat = b.heat_minutes;
  return {
    heat_minutes:
      heat === undefined
        ? (kept?.heat_minutes ?? null)
        : heat === null
          ? null
          : int(b, "heat_minutes", 1, HEAT_MAX),
    how_to_join:
      b.how_to_join === undefined
        ? (kept?.how_to_join ?? null)
        : (nullableStr(b, "how_to_join", JOIN_MAX) ?? null),
  };
}

/** Writes them; the names of the ones that changed. */
export async function saveScreenFields(
  c: SqlClient,
  id: string,
  next: ScreenFields,
  was: ScreenFields | null = null,
): Promise<string[]> {
  await c.query(
    `UPDATE tournament_sessions SET heat_minutes = $2, how_to_join = $3 WHERE id = $1`,
    [id, next.heat_minutes, next.how_to_join],
  );
  return (["heat_minutes", "how_to_join"] as const).filter((k) => next[k] !== (was?.[k] ?? null));
}

/** The session row with the two fields, as they are read back (store.ts selects `*`). */
type Row = SessionRow & Partial<ScreenFields>;
export const screenFieldsIn = (s: SessionRow): ScreenFields => ({
  heat_minutes: (s as Row).heat_minutes ?? null,
  how_to_join: (s as Row).how_to_join ?? null,
});

const stepAt = (steps: { step: string; state: string; taken_at: string | null }[], step: string) =>
  steps.find((x) => x.step === step && x.state === "done")?.taken_at ?? null;
const iso = (d: Date | string | null | undefined) => (d == null ? null : new Date(d).toISOString());

/**
 * When the phase began, or null where the timeline does not say. `finalistsAt`: when the final's
 * finalists were confirmed, for the intro that waits for them.
 */
export function phaseSince(
  kind: string,
  l: Loaded,
  match?: RunMatch,
  finalistsAt?: Date | string | null,
): string | null {
  const run = l.s.run;
  switch (kind) {
    case "last_call":
      return iso(l.s.last_call_at);
    case "lobby":
      return iso(l.s.lobby_opened_at);
    case "teams":
      return stepAt(run?.steps ?? [], "make_teams");
    case "called":
      return stepAt(run?.steps ?? [], "announce");
    case "live":
      return startedAt(run);
    case "scoring":
      // A bracket scores a match; any other session scores the run (contracts/matches.md).
      return (match === undefined ? null : stepAt(match.steps, "start_scoring")) ?? stepAt(run?.steps ?? [], "start_scoring"); // prettier-ignore
    case "reveal":
    case "champion":
      return iso((l.s.reveal as { at?: string } | null)?.at);
    case "finalists": {
      // The intro's window opens its tournament's minutes before the final (#1184, the arc's start),
      // or later when the lead confirms the finalists inside it: the intro starts then, with its
      // full-screen opening (#1253).
      const lead = timingOf(l.t.settings, "finalist_intro_minutes");
      const opens = new Date(l.s.starts_at).getTime() - lead * 60_000;
      const confirmed = finalistsAt == null ? NaN : new Date(finalistsAt).getTime();
      return new Date(confirmed > opens ? confirmed : opens).toISOString();
    }
    default:
      return null;
  }
}

/**
 * The heat timer's zero: the latest start of a match being played, else the run's Lock and start
 * (only a bracket's matches have steps, contracts/matches.md; a heat is clocked from the run).
 */
function startedAt(run: RunView | null): string | null {
  const starts = (run?.matches ?? [])
    .filter((m) => m.state === "playing")
    .flatMap((m) => {
      const t = stepAt(m.steps, "start");
      return t === null ? [] : [t];
    })
    .sort();
  return starts[starts.length - 1] ?? stepAt(run?.steps ?? [], "lock_and_start");
}

/** The session's own extras for every frame: its place, size, format and number in the cup. */
export function sessionExtras(l: Loaded, order: { number: number; of: number } | null) {
  const { heat_minutes, how_to_join } = screenFieldsIn(l.s);
  return {
    label: l.s.label,
    place: l.s.place,
    places: l.s.places,
    team_size: l.s.settings.team_size,
    template: l.s.settings.template,
    best_of: l.s.settings.best_of,
    heat_minutes,
    how_to_join,
    number: order?.number ?? null,
    of: order?.of ?? null,
  };
}

/** A session's place among its tournament's sessions (the final not counted), by start. */
export async function sessionOrder(c: SqlClient, l: Loaded) {
  if (l.s.is_final) return null;
  const { rows } = await c.query(
    `SELECT id FROM tournament_sessions WHERE tournament_id = $1 AND status <> 'cancelled' AND NOT is_final ORDER BY starts_at, id`,
    [l.s.tournament_id],
  );
  const ids = (rows as { id: string }[]).map((r) => r.id);
  const at = ids.indexOf(l.s.id);
  return at === -1 ? null : { number: at + 1, of: ids.length };
}

/**
 * The last call's "Already in" row: the first sign-ups by name, and how many more; `everyone` for
 * the final stretch, which lists every name (#1184, r5-09c).
 */
export function alreadyIn(l: Loaded) {
  const names = l.registrations.filter((r) => r.state === "registered").map((r) => ({ name: r.name })); // prettier-ignore
  return { already_in: names.slice(0, ALREADY_IN), already_more: Math.max(0, names.length - ALREADY_IN), everyone: names }; // prettier-ignore
}

/** The same person: by account, else by Discord account; never by the nick, which two may share. */
const same = (a: Person, b: Person) =>
  a.user_id !== null && b.user_id !== null
    ? a.user_id === b.user_id
    : a.discord_user_id !== null && a.discord_user_id === b.discord_user_id;

/** A player's cup standing as the frames write it after the nick ("3rd · 13 pts"), or null. */
export function standingOf(standings: StandingRow[], who: Person) {
  const r = standings.find((x) => same(x.person, who));
  return r === undefined
    ? null
    : { rank: r.rank, points: r.points, text: `${place(r.rank)} · ${String(r.points)} pts` };
}

/** A standing's move since the last session, or null for none (the trend marker draws nothing). */
export function moveOf(before: StandingRow[], now: StandingRow) {
  const was = before.find((x) => same(x.person, now.person));
  if (was === undefined || was.rank === now.rank) return null;
  return { dir: was.rank > now.rank ? "up" : "down", by: Math.abs(was.rank - now.rank) };
}

/**
 * Whether a player is in voice, from the bot: after Announce, who it found not in voice is out; else
 * the lobby's roster says who is there. Null where the bot has said nothing about them.
 */
export function voiceOf(l: Loaded, name: string): "in" | "out" | null {
  if ((l.s.not_in_voice as Missing[]).some((m) => m.name === name)) return "out";
  const roster = l.s.lobby_roster;
  if (roster?.present.includes(name) === true) return "in";
  return roster?.missing.includes(name) === true ? "out" : null;
}

const sidesText = (m: RunMatch) =>
  m.sides.length < 2 ? null : m.sides.map((s) => s.name).join(" vs ");

export interface NextRow {
  at: string;
  /** An estimate ("≈"): the run's matches; a session's start is planned. */
  approx: boolean;
  title: string;
  line: string | null;
  where: string;
  note: string;
  /**
   * What the row is, with its counts (a session's signed and places, the final's size), beside
   * the English line and note: a screen writes them in its event's language (#1606).
   */
  kind: "match" | "session" | "final";
  /** A match's sides' names beside its English `line`: a screen joins them its own way (#1606). */
  sides?: string[] | null;
  /** A match's parts beside its English `title` (screen-bracket.ts, matchParts). */
  round_side?: string | null;
  round_place?: string | number | null;
  match_number?: number | null;
  signed?: number;
  places?: number | null;
  final_size?: number;
}

/**
 * Next up as a day schedule (frame 06d), this tournament's only ("<cup> tonight"): the run's
 * waiting matches at their round's planned start (an estimate that holds still between reads),
 * then tonight's sessions not started, then the final.
 */
export function nextUp(here: Loaded, tonight: Loaded[], final: Loaded | undefined, now: number) {
  const rows: NextRow[] = [];
  const run = here.s.run;
  const name = sessionName(here.s);
  if (run !== null) {
    for (const m of run.matches.filter((x) => x.state === "waiting")) {
      rows.push({ at: roundAt(here, run, m.round), approx: true, title: m.label, line: sidesText(m), sides: m.sides.length < 2 ? null : m.sides.map((s) => s.name), where: name, note: "this session", kind: "match", ...matchParts(run, m.id) }); // prettier-ignore
    }
  }
  const cup = (l: Loaded) => l.s.tournament_id === here.s.tournament_id;
  const later = tonight
    .filter(
      (l) =>
        cup(l) && l.s.id !== here.s.id && !l.s.is_final && new Date(l.s.starts_at).getTime() > now,
    )
    .filter((l) => l.s.status !== "cancelled" && l.s.status !== "finished")
    .sort((a, b) => new Date(a.s.starts_at).getTime() - new Date(b.s.starts_at).getTime());
  for (const l of later) {
    const signed = l.registrations.filter((r) => r.state === "registered").length;
    const of = l.s.places === null ? "" : ` of ${String(l.s.places)}`;
    rows.push({ at: new Date(l.s.starts_at).toISOString(), approx: false, title: sessionName(l.s), line: `${String(signed)}${of} signed up`, where: l.s.game_name, note: "next session", kind: "session", signed, places: l.s.places ?? null }); // prettier-ignore
  }
  if (final !== undefined && cup(final) && final.s.id !== here.s.id) {
    const size = final.t.settings.final_size;
    rows.push({ at: new Date(final.s.starts_at).toISOString(), approx: false, title: sessionName(final.s), line: `top ${String(size)} of the standings`, where: final.t.name, note: "the final", kind: "final", final_size: size }); // prettier-ignore
  }
  return rows.slice(0, NEXT_ROWS);
}

export interface WindowSeason {
  standings: StandingRow[];
  /** The standings before the latest finished session: the moves' other end. */
  before: StandingRow[];
  finalSize: number;
}

/** The race to the final (sheet 24 #3; r4-06c): the cut and each row's move since the last session. */
export function raceRows(season: WindowSeason) {
  const cut = season.standings[season.finalSize - 1]?.points ?? 0;
  const rows = season.standings.slice(0, season.finalSize + 4).map((r) => {
    const inFinal = r.rank <= season.finalSize;
    return {
      rank: r.rank,
      name: r.person.name,
      points: r.points,
      in_final: inFinal,
      move: moveOf(season.before, r),
      ...(inFinal ? {} : { points_to_cut: Math.max(1, cut - r.points) }),
    };
  });
  return { final_size: season.finalSize, cut_points: cut, rows };
}

/**
 * A player as the teams and the heat draw them: the nick, the cup standing, the voice disc. The
 * standing's rank and points beside its English text let a screen write it in its event's language.
 */
export const playerOf = (l: Loaded, standings: StandingRow[]) => (who: Person) => {
  const s = standingOf(standings, who);
  return {
    name: who.name,
    standing: s?.text ?? null,
    standing_rank: s?.rank ?? null,
    standing_points: s?.points ?? null,
    voice: voiceOf(l, who.name),
  };
};

/** A bracket's matches called and not started yet: they break into the live cycle at once. */
function calledMatches(l: Loaded, run: RunView) {
  const name = (id: string) => run.entrants.find((e) => e.id === id)?.name ?? "Removed player";
  return run.matches
    .filter((m) => m.state === "waiting" && stepAt(m.steps, "announce") !== null)
    .map((m) => ({
      label: m.label,
      ...matchParts(run, m.id),
      teams: m.sides.map((s) => ({
        name: s.name,
        room: s.team_id === null ? null : (l.s.rooms[`team:${s.team_id}`] ?? null),
        members: s.entrant_ids.map((id) => ({ name: name(id) })),
      })),
    }));
}

/**
 * The live cycle's pages (06a–d): now playing (the heat timer from the latest start, "ends ≈"
 * only with a planned heat length, who plays with their standing, what is at stake), the race,
 * next up, and the matches called meanwhile.
 */
export function liveExtras(
  l: Loaded,
  season: WindowSeason,
  tonight: Loaded[],
  final: Loaded | undefined,
  now: number,
) {
  const run = l.s.run;
  if (run === null) return {};
  const playing = run.matches.filter((m) => m.state === "playing");
  const ids = new Set(playing.flatMap((m) => m.sides.flatMap((s) => s.entrant_ids)));
  const player = playerOf(l, season.standings);
  const players = run.entrants.filter((e) => ids.has(e.id)).map(player);
  const started = startedAt(run);
  const heat = screenFieldsIn(l.s).heat_minutes;
  const ends =
    started === null || heat === null ? null : new Date(Date.parse(started) + heat * MINUTE).toISOString(); // prettier-ignore
  return {
    now_playing:
      players.length === 0 ? null : { started_at: started, ends_at: ends, heat_minutes: heat, players }, // prettier-ignore
    points: l.t.settings.points,
    race: l.s.is_final || season.standings.length === 0 ? null : raceRows(season),
    next_up: nextUp(l, tonight, final, now),
    called: calledMatches(l, run),
  };
}
