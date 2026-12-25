/**
 * The contract's shapes (contracts/tournament.md; events.md, Tournament): the Session, the Match
 * and the Tournament, built from the rows and the run as its latest event carried it.
 */
import { screenFieldsIn } from "./screen-window.js";
import type { Loaded } from "./store.js";
import type { MatchRow, Person, RunMatch, RunSide, RunView, SessionRow, TournamentRow } from "./types.js"; // prettier-ignore

const iso = (d: Date | null): string | null => (d === null ? null : new Date(d).toISOString());

export const isBracket = (s: Pick<SessionRow, "settings">): boolean =>
  s.settings.template === "single_elimination" || s.settings.template === "double_elimination";

/** The one match of a session that is not a bracket (contracts/tournament.md, The Match). */
export const singleMatchId = (sessionId: string): string => `${sessionId}-m1`;

/**
 * The run's matches by the module's match ids: a bracket's are matches' own, any other session's
 * one match is `singleMatchId`. The scoring page and the privacy delete find a match by it.
 */
export const runMatches = (
  s: Pick<SessionRow, "id" | "settings">,
  run: RunView,
): [string, RunMatch][] =>
  // prettier-ignore
  isBracket(s)
    ? run.matches.map((m) => [m.id, m])
    : run.matches.slice(0, 1).map((m) => [singleMatchId(s.id), m]);

export const sessionName = (s: Pick<SessionRow, "game_name" | "label">): string =>
  s.label === "" ? s.game_name : `${s.game_name} ${s.label}`;

/** Sides not yet out (gap 4): before Lock the sides there will be, then those still playing. */
function teamsLeft(l: Loaded): number {
  const { s } = l;
  const run = s.run;
  if (s.status === "cancelled") return 0;
  if (s.status === "finished") return 1;
  const signed = l.registrations.length;
  if (run === null || run.state === "setup") {
    if (run !== null && run.teams.length > 0) return run.teams.length;
    return s.settings.team_size <= 1 ? signed : Math.floor(signed / s.settings.team_size);
  }
  const sides = new Set(run.matches.flatMap((m) => m.sides.map((x) => x.side_id)));
  if (!isBracket(s)) return sides.size;
  const lives = s.settings.template === "double_elimination" ? 2 : 1;
  const losses = new Map<string, number>();
  for (const m of run.matches) {
    if (m.state !== "scored" || m.winner === null) continue;
    for (const x of m.sides)
      if (x.side_id !== m.winner) losses.set(x.side_id, (losses.get(x.side_id) ?? 0) + 1);
  }
  return [...sides].filter((x) => (losses.get(x) ?? 0) < lives).length;
}

export function tournamentRef(t: TournamentRow) {
  return { id: t.id, name: t.name };
}

export function sessionView(l: Loaded) {
  const { s, t } = l;
  return {
    id: s.id,
    tournament_id: s.tournament_id,
    tournament: tournamentRef(t),
    name: sessionName(s),
    label: s.label,
    game: { id: s.game_id, name: s.game_name, art_url: s.game_art_url },
    starts_at: new Date(s.starts_at).toISOString(),
    registration_opens_at: iso(s.registration_opens_at),
    registration_closes_at: new Date(s.registration_closes_at).toISOString(),
    // Set by a reopening, cleared when sign-up closes again.
    registration_reopened_until: iso(s.registration_reopened_until),
    ends_at: iso(s.ends_at),
    status: s.status,
    is_final: s.is_final,
    checkin_enabled: false,
    matches: l.matches.map((m) => ({ id: m.id, label: m.label })),
    voice_plan: s.settings.team_size > 1 ? "team" : "none",
    registered_count: l.registrations.length,
    checked_in_count: 0,
    teams_left: teamsLeft(l),
    last_call: s.status === "registration_open" && s.last_call_at !== null,
    mode: s.mode,
    settings: s.settings,
    show_preset: s.show_preset,
    instructions_url: s.instructions_url,
    // The screens' two (#1089): the planned heat length and the how-to-join line.
    ...screenFieldsIn(s),
    where: s.place,
    lobby_id: s.lobby_id,
    run_id: s.run_id,
    cancel_reason: s.cancel_reason,
    places: s.places,
    revision: s.revision,
  };
}

export type SessionView = ReturnType<typeof sessionView>;

const personOf = (run: RunView, entrantId: string): Person | null => {
  const e = run.entrants.find((x) => x.id === entrantId);
  return e === undefined
    ? null
    : { user_id: e.user_id, discord_user_id: e.discord_user_id, name: e.name };
};

/** A side as the catalogue's Match team: `team_id` and `name` null for a solo player. */
export function teamOf(run: RunView, side: RunSide) {
  const people = side.entrant_ids
    .map((id) => personOf(run, id))
    .filter((p): p is Person => p !== null);
  return {
    team_id: side.team_id,
    name: side.team_id === null ? null : side.name,
    user_ids: people.map((p) => p.user_id).filter((u): u is string => u !== null),
    people,
  };
}

/** The sides of a tournament match: a bracket match's own, or every side of the run. */
export function sidesOf(l: Loaded, m: MatchRow): RunSide[] {
  const run = l.s.run;
  if (run === null) return [];
  if (isBracket(l.s)) return run.matches.find((x) => x.id === m.id)?.sides ?? [];
  const first = run.matches[0];
  if (first !== undefined) return first.sides;
  if (run.teams.length > 0)
    return run.teams.map((team) => ({
      side_id: team.id,
      team_id: team.id,
      name: team.name,
      entrant_ids: team.members.map((x) => x.entrant_id),
    }));
  return run.entrants.map((e) => ({
    side_id: e.id,
    team_id: null,
    name: e.name,
    entrant_ids: [e.id],
  }));
}

export function matchView(l: Loaded, m: MatchRow) {
  const { s } = l;
  const sides = sidesOf(l, m);
  const rooms = sides
    .map((x) => (x.team_id === null ? undefined : s.rooms[`team:${x.team_id}`]))
    .filter((n): n is string => n !== undefined);
  const lobby = s.rooms.lobby;
  return {
    id: m.id,
    session_id: s.id,
    label: m.label,
    round: m.round,
    teams: s.run === null ? [] : sides.map((x) => teamOf(s.run as RunView, x)),
    voice_channels: rooms.length > 0 ? rooms : lobby === undefined ? [] : [lobby],
    where: s.place,
    lobby_id: s.lobby_id,
    called_at: iso(m.called_at),
    started_at: iso(m.started_at),
    finished_at: iso(m.finished_at),
  };
}

export function tournamentView(t: TournamentRow) {
  return {
    id: t.id,
    name: t.name,
    is_default: t.is_default,
    settings: t.settings,
    revision: t.revision,
  };
}
