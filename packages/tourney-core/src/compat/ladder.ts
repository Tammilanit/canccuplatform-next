// finals-core v1.0.1's `ladder`, kept export for export over presets.finals so the Finals app
// can run unchanged (docs/plans/tourney-core.md, What stays compatible). Unlike the general
// API it keeps v1's defaults: `Math.random`, the `eight` format, and `eight` for an unknown one.
import { champion as championOf, draw, next, validate_result } from "../engine.js";
import { finals } from "../presets/finals.js";
import { shuffle as shuffleWith } from "../rng.js";
import type { Format as Data, Game } from "../types.js";

/** Season format; unknown values fall back to `'eight'`. */
export type Format = "eight" | "four" | "fourqc" | "three" | "six" | "nine" | "twelve";
export type TeamId = number;
export type Rng = () => number;

/** One match of a season. `result` lists team ids from 1st place down, or null while unplayed. */
export interface Match {
  round: number;
  teams: TeamId[];
  result: TeamId[] | null;
}

export interface RoundInfo {
  name: string;
  format: "cashout" | "quickcash" | "final";
  /** Number of placements a result records. */
  advance: number;
}
export type Rounds = Record<number, RoundInfo>;

/** The next round to create: one group of team ids per match. */
export interface NextRound {
  round: number;
  groups: TeamId[][];
}

const known = (format: unknown): Format | null => (finals.isFinalsFormat(format) ? format : null);
const dataOf = (format: unknown): Data => finals.formats[known(format) ?? "eight"];

const roundsOf = (name: Format): Rounds =>
  Object.fromEntries(
    finals.formats[name].rounds.map((r, i) => [
      i + 1,
      { name: r.name, format: r.mode as RoundInfo["format"], advance: r.advance },
    ]),
  );

export const CAPACITY: Record<Format, number> = {
  twelve: 12,
  nine: 9,
  eight: 8,
  six: 6,
  four: 4,
  fourqc: 4,
  three: 3,
};
export const ROUNDS_EIGHT: Rounds = roundsOf("eight");
export const ROUNDS_FOUR: Rounds = roundsOf("four");
export const ROUNDS_FOURQC: Rounds = roundsOf("fourqc");
export const ROUNDS_THREE: Rounds = roundsOf("three");
export const ROUNDS_SIX: Rounds = roundsOf("six");
export const ROUNDS_NINE: Rounds = roundsOf("nine");
export const ROUNDS_TWELVE: Rounds = roundsOf("twelve");
const ROUNDS: Record<Format, Rounds> = {
  eight: ROUNDS_EIGHT,
  four: ROUNDS_FOUR,
  fourqc: ROUNDS_FOURQC,
  three: ROUNDS_THREE,
  six: ROUNDS_SIX,
  nine: ROUNDS_NINE,
  twelve: ROUNDS_TWELVE,
};

export function roundsFor(format?: string): Rounds {
  return ROUNDS[known(format) ?? "eight"];
}

export function finalRound(format?: string): number {
  return dataOf(format).rounds.length;
}

export function shuffle<T>(items: readonly T[], rng: Rng = Math.random): T[] {
  return shuffleWith(items, rng);
}

/** v1's matches carry no group: a series round's games are group 0, others their index. */
export function toGames(matches: readonly Match[], format: Data): Game[] {
  const seen = new Map<number, number>();
  return matches.map((m) => {
    const index = seen.get(m.round) ?? 0;
    seen.set(m.round, index + 1);
    const series = format.rounds[m.round - 1]?.series !== undefined;
    return { round: m.round, group: series ? 0 : index, teams: m.teams, result: m.result };
  });
}

/** Throws unless `teamIds.length === CAPACITY[format]`. */
export function drawRound1(
  teamIds: readonly TeamId[],
  rng: Rng = Math.random,
  format: Format = "eight",
): TeamId[][] {
  const capacity = CAPACITY[format] as number | undefined;
  // v1's message, `undefined` included for an unknown format.
  if (teamIds.length !== capacity) throw new Error(`Exactly ${capacity} teams are required`);
  return draw(dataOf(format), teamIds, rng) as TeamId[][];
}

/** Returns `order` or throws with a message fit for an admin. */
export function validateResult(match: Match, order: TeamId[], format: Format = "eight"): TeamId[] {
  const game = { round: match.round, group: 0, teams: match.teams, result: null };
  validate_result(dataOf(format), game, order);
  return order;
}

/** Null when nothing can be created yet (or the season is done). */
export function nextRound(
  matches: readonly Match[],
  rng: Rng = Math.random,
  format: Format = "eight",
): NextRound | null {
  const data = dataOf(format);
  const n = next(data, toGames(matches, data), rng);
  return n && { round: n.round, groups: n.games.map((g) => g.teams as TeamId[]) };
}

export function champion(matches: readonly Match[], format: Format = "eight"): TeamId | null {
  const data = dataOf(format);
  return championOf(data, toGames(matches, data)) as TeamId | null;
}

/** v1.1.0's addition (E13): `current` when its capacity is `n`, else the first that fits, else null. */
export function formatForTeams(n: number, current?: string): Format | null {
  return finals.format_for_teams(n, current);
}
