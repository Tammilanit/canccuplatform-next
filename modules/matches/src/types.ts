/** A run as the tables hold it (migrations/001_matches.sql), read whole for each write. */
import type { Format } from "@lanstage/tourney-core";

export type Mode = "one_match" | "team_best_of_n" | "solo_rounds";
export type TemplateKind = "single_elimination" | "double_elimination" | "heat";
export type RunState = "setup" | "locked" | "done" | "cancelled";
export type StepState = "pending" | "done" | "not_needed";

export interface Settings {
  /** 1 is solo play: the sides are the entrants themselves. */
  team_size: number;
  /** Per match (1, 3 or 5); the final's own in `final_best_of`. */
  best_of: number;
  final_best_of: number;
  /** Solo over several rounds: the games each player plays. */
  rounds: number;
  solo_scoring: "sum" | "average";
  /** Null: one match of every side. */
  template: TemplateKind | null;
  third_place: boolean;
  reset_final: boolean;
  /** The caller's most sides (the tournament: 8), or none. */
  team_limit: number | null;
  /** The game's sides in one match. */
  teams_per_match: { min: number; max: number };
  match_minutes: number;
  changeover_minutes: number;
}

export interface Person {
  user_id: string | null;
  discord_user_id: string | null;
  name: string;
}

export interface Entrant extends Person {
  id: string;
  position: number;
}

export interface Team {
  id: string;
  number: number;
  name: string;
  formed_by: "crew" | "random";
  members: { entrant_id: string; pinned: boolean }[];
}

export interface RunRow {
  id: string;
  purpose: string;
  owner_module: string;
  owner_id: string | null;
  game_id: string | null;
  game_name: string;
  game_key: string;
  mode: Mode;
  settings: Settings;
  state: RunState;
  format: Format | null;
  seed: string | null;
  seeding: string[] | null;
  runner_user_id: string | null;
  runner_name: string | null;
  runner_since: Date | null;
  delay_minutes: number;
  restarts: number;
  placements: Placement[] | null;
  cancel_reason: string | null;
  revision: number;
  created_at: Date;
  locked_at: Date | null;
  settled_at: Date | null;
  cancelled_at: Date | null;
}

export interface RoundRow {
  number: number;
  seed: string;
  opened_at: Date;
}

export type MatchState = "waiting" | "playing" | "scoring" | "scored";

export interface MatchRow {
  id: string;
  round: number;
  grp: number;
  label: string;
  sides: string[];
  state: MatchState;
  runner_user_id: string | null;
  runner_name: string | null;
  runner_since: Date | null;
  scored_at: Date | null;
}

export interface GameRow {
  match_id: string;
  number: number;
  result: string[];
}

export interface StepRow {
  scope: string;
  step: string;
  position: number;
  state: StepState;
  taken_by_user_id: string | null;
  taken_by_name: string | null;
  taken_at: Date | null;
}

export type RequestKind = "rooms" | "moves" | "roster" | "messages" | "release";

export interface RequestRow {
  id: string;
  kind: RequestKind;
  match_id: string | null;
  payload: Record<string, unknown>;
  state: "sent" | "answered";
  sent_at: Date;
  answered_at: Date | null;
  answer: Record<string, unknown> | null;
}

export interface RoomRow {
  room_key: string;
  channel_id: string;
  name: string;
}

/** One side's place in the run: `place` null is "took part". */
export interface Placement {
  place: number | null;
  side_id: string;
  team_id: string | null;
  entrant_ids: string[];
  people: Person[];
}

export interface Run {
  run: RunRow;
  entrants: Entrant[];
  teams: Team[];
  apart: [string, string][];
  rounds: RoundRow[];
  matches: MatchRow[];
  games: GameRow[];
  steps: StepRow[];
  requests: RequestRow[];
  rooms: RoomRow[];
}

/** Who acts: a crew member's session, or the owning module (contracts/matches.md, Internal). */
export interface Actor {
  user_id: string | null;
  name: string;
  /** The calling module for an internal call; null for a person. */
  service: string | null;
}
