/** The tables' rows (migrations/001_tournament.sql) and the parts of a matches Run read here. */

export type Mode = "one_match" | "team_best_of_n" | "solo_rounds";
export type Status =
  "scheduled" | "registration_open" | "registration_closed" | "running" | "finished" | "cancelled";

export interface Person {
  user_id: string | null;
  discord_user_id: string | null;
  name: string;
}

/** Points by place (core `Table`): `ranks[0]` for 1st, `rest` for everyone else who played. */
export interface PointsTable {
  ranks: number[];
  rest: number;
  no_show: number;
}

/** The screens' fixed icon set for awards (#1090, r2-08a): the medal is the default. */
export const AWARD_ICONS = ["star", "crosshair", "bolt", "medal"] as const;
export type AwardIcon = (typeof AWARD_ICONS)[number];

export interface AwardType {
  id: string;
  name: string;
  points: number;
  /** Additive (#1090): kept without one before it, read as the medal. */
  icon?: AwardIcon;
}

export interface TournamentSettings {
  points: PointsTable;
  final_size: number;
  award_types: AwardType[];
  lobby_minutes: number;
  last_call_minutes: number;
  /**
   * The hall's times (#1184, #1222): the final's champion hold, intro lead and card dwell, a
   * session's results hold and open lobby's hold, the race's window. A tournament saved before
   * them has none (timings.ts: timingOf reads the default).
   */
  reveal_minutes?: number;
  lobby_hold_minutes?: number;
  race_minutes?: number;
  champion_minutes?: number;
  finalist_intro_minutes?: number;
  finalist_card_seconds?: number;
}

export interface TournamentRow {
  id: string;
  name: string;
  is_default: boolean;
  settings: TournamentSettings;
  tie_break: string[];
  leaderboard_version: number;
  revision: number;
  created_at: Date;
}

/** The run's settings, as matches takes them (contracts/matches.md, The Run). */
export interface RunSettings {
  team_size: number;
  template: "single_elimination" | "double_elimination" | "heat" | null;
  best_of: number;
  final_best_of: number;
  third_place: boolean;
  reset_final: boolean;
  match_minutes: number;
  rounds: number;
  solo_scoring: "sum" | "average";
}

export interface SessionRow {
  id: string;
  tournament_id: string;
  game_id: string | null;
  game_name: string;
  game_art_url: string | null;
  /** The copy `game_art_url` names, on the event's files (game-art.ts); null for a link or none. */
  game_art_file: string | null;
  game_art_bytes: number;
  game_art_source: string | null;
  label: string;
  places: number | null;
  starts_at: Date;
  registration_opens_at: Date | null;
  registration_closes_at: Date;
  registration_reopened_until: Date | null;
  ends_at: Date | null;
  status: Status;
  is_final: boolean;
  mode: Mode;
  settings: RunSettings;
  show_preset: string | null;
  /** The optional instructions page, an https link (D23 A). */
  instructions_url: string | null;
  place: string | null;
  lobby_id: string | null;
  run_id: string;
  run: RunView | null;
  run_revision: number;
  rooms: Record<string, string>;
  last_call_at: Date | null;
  lobby_opened_at: Date | null;
  cancel_reason: string | null;
  results: unknown[] | null;
  /** The latest lobby roster, names only (where-to-go.ts); null before one or once it ended. */
  lobby_roster: { captured_at: string; present: string[]; missing: string[] } | null;
  /** Who the bot found not in voice at Announce (where-to-go.ts, Missing). */
  not_in_voice: unknown[];
  /** The reveal as Score ready sent it, with its time (settle.ts, reveal). */
  reveal: Record<string, unknown> | null;
  revision: number;
  created_at: Date;
}

export interface RegistrationRow extends Person {
  session_id: string;
  user_id: string;
  state: "registered" | "cant_make_it";
  added_by: "self" | "crew" | "finalist";
  registered_at: Date;
}

export interface MatchRow {
  session_id: string;
  id: string;
  label: string;
  round: number;
  called_at: Date | null;
  started_at: Date | null;
  finished_at: Date | null;
  results: unknown[] | null;
}

/** Who acts: a person, or the scheduler and the run's events (`user_id` null). */
export interface Actor {
  user_id: string | null;
  name: string;
}

// --- The parts of matches' Run this module reads (contracts/matches.md, The Run) ---

export interface RunStep {
  step: string;
  state: "pending" | "done" | "not_needed";
  taken_by: { user_id: string | null; name: string } | null;
  taken_at: string | null;
  undoable: boolean;
}

export interface RunSide {
  side_id: string;
  team_id: string | null;
  name: string;
  entrant_ids: string[];
}

export interface RunMatch {
  id: string;
  round: number;
  /** The match's group in its round of the run's format (contracts/matches.md). */
  group?: number;
  label: string;
  state: "waiting" | "playing" | "scoring" | "scored";
  sides: RunSide[];
  runner: { user_id: string | null; name: string } | null;
  steps: RunStep[];
  games: { number: number; result: string[] }[];
  winner: string | null;
}

export interface RunEntrant extends Person {
  id: string;
}

export interface RunTeam {
  id: string;
  name: string;
  formed_by: string;
  members: { entrant_id: string; pinned: boolean }[];
}

export interface RunPlacement {
  place: number | null;
  side_id: string;
  team_id: string | null;
  entrant_ids: string[];
  people: Person[];
}

export interface RunRequest {
  id: string;
  kind: string;
  match_id: string | null;
  state: string;
  sent_at: string;
  /** A `moves` request's people in voice whom the bot could not move. */
  not_moved?: (Person & { team: string | null; room: { name: string | null } | null })[];
}

export interface RunView {
  id: string;
  owner: { module: string; id: string | null };
  game: { id: string | null; name: string };
  mode: Mode;
  settings: Record<string, unknown>;
  state: "setup" | "locked" | "done" | "cancelled";
  runner: { user_id: string | null; name: string; since?: string | null } | null;
  steps: RunStep[];
  entrants: RunEntrant[];
  teams: RunTeam[];
  leftovers: string[];
  keep_apart: [string, string][];
  rounds: { number: number; match_ids: string[] }[];
  matches: RunMatch[];
  next_round_open: boolean;
  rooms: { room_key: string; channel_id: string; name: string }[];
  requests: RunRequest[];
  placements: RunPlacement[] | null;
  /** The core's built format, frozen at Lock: its id, its rounds and each round's groups (matches). */
  format?: { id?: string; rounds: { groups?: unknown[] | null }[] } | null;
  delay_minutes: number;
  revision: number;
}
