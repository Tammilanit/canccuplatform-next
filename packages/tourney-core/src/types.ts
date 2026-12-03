/** A team's or a player's id. 0 is a valid id. */
export type Id = number | string;
/** A random source in [0, 1). The general API never falls back to `Math.random`. */
export type Rng = () => number;

/**
 * Where a round's teams come from. `round` is 1-based; `group` narrows a selection to one
 * group (one game, or one series) of that round. `seed` is 1-based in the entrants' order.
 */
export type Selection =
  | { from: "entrants"; seed?: number }
  | { from: "losers"; round: number; group?: number }
  | { from: "places"; round: number; first?: number; last?: number; group?: number }
  | { from: "winner"; round: number; group?: number }
  | { from: "teams"; round: number; group?: number }
  | { from: "game_winners"; round: number; group?: number };

/** `keep` keeps the selected order; the others shuffle with the caller's `rng`. */
export type Arrange = "keep" | "shuffle" | "shuffle_no_repeat";

/** The same teams play again until one has `first_to` wins or `max_games` were played. */
export interface Series {
  first_to: number;
  max_games?: number;
}

export interface Round {
  name: string;
  /** An opaque label for the game mode; the core never reads it. */
  mode?: string;
  /** All the round's teams, cut into groups of `size` after `arrange`. */
  pool?: readonly Selection[];
  /** Or one list of selections per group, for brackets. */
  groups?: readonly (readonly Selection[])[];
  arrange: Arrange;
  /** Teams per group in the `pool` form. */
  size?: number;
  /** Placements a result records. */
  advance: number;
  series?: Series;
  /**
   * A bracket reset: played only when the round before it (one group of two) was won by its
   * second team, the side that came from the losers bracket.
   */
  reset?: boolean;
}

export interface Format {
  id: string;
  name: string;
  entrants: number;
  teams_per_match: { min: number; max: number };
  rounds: readonly Round[];
  /** Placement bands after the champion (band 1): `bands[0]` is band 2, and so on. */
  bands: readonly (readonly Selection[])[];
}

/** One game. `result` lists ids from 1st place down, or null while unplayed. */
export interface Game {
  round: number;
  /** Which group of its round the game belongs to; the games of one series share it. */
  group: number;
  teams: readonly Id[];
  result: readonly Id[] | null;
}

export interface NextGames {
  round: number;
  games: { group: number; teams: Id[] }[];
}
