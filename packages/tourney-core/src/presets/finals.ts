// THE FINALS: the seven formats of finals-core v1.0.1 written as data, with v1's round names
// and game modes, its ranking deltas and its rating range (docs/plans/tourney-core.md).
import type { Table } from "../scoring.js";
import type { Format, Round, Selection } from "../types.js";

export type FinalsFormat = "eight" | "four" | "fourqc" | "three" | "six" | "nine" | "twelve";

const E: Selection = { from: "entrants" };
const L = (round: number): Selection => ({ from: "losers", round });
const P = (round: number, first?: number, last?: number): Selection =>
  first === undefined
    ? { from: "places", round }
    : { from: "places", round, first, last: last ?? first };
const W = (round: number): Selection => ({ from: "winner", round });
const teams = (round: number): Selection => ({ from: "teams", round });

const round = (
  name: string,
  mode: string,
  pool: Selection[],
  arrange: Round["arrange"],
  size: number,
  advance: number,
): Round => ({ name, mode, pool, arrange, size, advance });
const final = (...pool: Selection[]): Round => ({
  ...round("Final (Best of 3)", "final", pool, "keep", 2, 1),
  series: { first_to: 2, max_games: 3 },
});

const format = (
  id: FinalsFormat,
  entrants: number,
  rounds: Round[],
  tier: Selection | null,
): Format => ({
  id,
  name: `THE FINALS ${id}`,
  entrants,
  teams_per_match: { min: 2, max: 4 },
  rounds,
  // Band 2 is everyone in the final; band 3, when there is one, v1's "semifinal tier".
  bands: [[teams(rounds.length)], ...(tier ? [[tier]] : [])],
});

const formats: Record<FinalsFormat, Format> = {
  eight: format(
    "eight",
    8,
    [
      round("Round 1", "cashout", [E], "shuffle", 4, 1),
      round("Round 2", "quickcash", [L(1)], "shuffle_no_repeat", 3, 1),
      round("Semifinal", "cashout", [P(1), P(2)], "keep", 4, 2),
      final(P(3)),
    ],
    teams(3),
  ),
  four: format(
    "four",
    4,
    [
      round("Cashout", "cashout", [E], "shuffle", 4, 1),
      // The other three play Quick Cash until one of them has two wins, with no game limit.
      { ...round("Quick Cash Series", "quickcash", [L(1)], "keep", 3, 1), series: { first_to: 2 } },
      final(P(1), W(2)),
    ],
    { from: "game_winners", round: 2 },
  ),
  fourqc: format(
    "fourqc",
    4,
    [
      round("Cashout", "cashout", [E], "shuffle", 4, 1),
      round("Quick Cash", "quickcash", [L(1)], "keep", 3, 1),
      final(P(1), P(2)),
    ],
    teams(2),
  ),
  three: format(
    "three",
    3,
    [
      round("Quick Cash", "quickcash", [E], "shuffle", 3, 1),
      round("HEAD2HEAD", "quickcash", [L(1)], "keep", 2, 1),
      final(P(1), P(2)),
    ],
    null,
  ),
  six: format(
    "six",
    6,
    [
      round("Opening Quick Cash", "quickcash", [E], "shuffle", 3, 1),
      round("Losers Cashout", "cashout", [L(1)], "keep", 4, 2),
      round("Semifinal", "cashout", [P(1), P(2)], "keep", 4, 2),
      final(P(3)),
    ],
    teams(3),
  ),
  nine: format(
    "nine",
    9,
    [
      round("Quick Cash", "quickcash", [E], "shuffle", 3, 2),
      round("Second Chance Quick Cash", "quickcash", [L(1)], "keep", 3, 2),
      round("Cashout", "cashout", [P(1), P(2)], "shuffle", 4, 2),
      round("Semifinal", "cashout", [P(3)], "keep", 4, 2),
      final(P(4)),
    ],
    teams(4),
  ),
  twelve: format(
    "twelve",
    12,
    [
      round("Round 1", "cashout", [E], "shuffle", 4, 2),
      round("Quick Cash", "quickcash", [L(1)], "shuffle", 3, 1),
      round("Round 3", "cashout", [P(1), P(2)], "shuffle", 4, 3),
      // 2nd and 3rd of each round 3 cashout get a second chance.
      round("Second Chance", "cashout", [P(3, 2, 3)], "shuffle", 4, 2),
      round("Semifinal", "cashout", [P(3, 1), P(4)], "keep", 4, 2),
      final(P(5)),
    ],
    teams(5),
  ),
};

const usual: Table = { ranks: [3, 2, 1], rest: -2 };
// `nine` is written out with eight's values: the numbers v1 reached by its fallback.
const tables: Record<FinalsFormat, Table> = {
  eight: usual,
  four: usual,
  fourqc: usual,
  six: usual,
  nine: usual,
  twelve: { ranks: [4, 3, 2], rest: -2 },
  three: { ranks: [2, 1, 0], rest: -1 },
};

/**
 * The documented order for guessing a format from a team count: `fourqc` is only ever kept,
 * never guessed, which fixes the four/fourqc mix-up (E13).
 */
const GUESS: readonly FinalsFormat[] = ["twelve", "nine", "eight", "six", "four", "three"];

function isFinalsFormat(name: unknown): name is FinalsFormat {
  return typeof name === "string" && Object.hasOwn(formats, name);
}

/** `current` when its capacity is `n`, else the first format of that capacity, else null. */
function format_for_teams(n: number, current?: string): FinalsFormat | null {
  if (isFinalsFormat(current) && formats[current].entrants === n) return current;
  return GUESS.find((name) => formats[name].entrants === n) ?? null;
}

export const finals = {
  team_size: 3,
  teams_per_match: { min: 2, max: 4 },
  rating: { min: 0, max: 100, start: 50 },
  tries: 20,
  formats,
  tables,
  format_for_teams,
  isFinalsFormat,
};
