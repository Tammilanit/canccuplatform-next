import { TourneyError } from "./error.js";
import { shuffle, split } from "./rng.js";
import { groupsOf, groupWinner, select, type Context } from "./select.js";
import type { Format, Game, Id, NextGames, Rng } from "./types.js";

/** Tries before shuffle_no_repeat gives up reshuffling (inventory problem 5: v1 could hang). */
const NO_REPEAT_TRIES = 1000;

const repeats = (groups: readonly Id[][], avoid: readonly Id[][]): boolean =>
  groups.some((g) => avoid.some((s) => s.length === g.length && g.every((t) => s.includes(t))));

/** Fills round `round` from the games so far. */
function fill(round: number, ctx: Context, rng: Rng): Id[][] {
  const info = ctx.format.rounds[round - 1];
  if (!info) throw new TourneyError("unknown_round", "Unknown round");
  if (info.groups) return info.groups.map((g) => g.flatMap((sel) => select(sel, ctx).flat()));
  const parts = (info.pool ?? []).map((sel) => select(sel, ctx));
  const pool = parts.flat(2);
  const size = info.size ?? pool.length;
  if (info.arrange === "keep") return split(pool, size);
  if (info.arrange === "shuffle") return split(shuffle(pool, rng), size);
  // Never repeat a group of the round the pool came from (THE FINALS' eight, round 2).
  const avoid = parts.flat(1);
  let groups: Id[][] = [];
  for (let i = 0; i < NO_REPEAT_TRIES; i++) {
    groups = split(shuffle(pool, rng), size);
    if (!repeats(groups, avoid)) return groups;
  }
  // Only a broken random source gets here (a real one fails a try 1 time in 10): swapping one
  // team between the first two groups mixes two of the groups to avoid.
  const [a = [], b = []] = groups;
  [a[a.length - 1], b[0]] = [b[0] as Id, a[a.length - 1] as Id];
  return groups;
}

/** Round 1's groups. `entrant_ids` are in seed order; `keep` rounds use that order. */
export function draw(format: Format, entrant_ids: readonly Id[], rng: Rng): Id[][] {
  if (entrant_ids.length !== format.entrants) {
    throw new TourneyError("wrong_entrants", `Exactly ${format.entrants} teams are required`);
  }
  if (new Set(entrant_ids).size !== entrant_ids.length) {
    throw new TourneyError("wrong_entrants", "Each entrant may enter once");
  }
  return fill(1, { format, games: [], entrants: entrant_ids }, rng);
}

/** Returns `order` (ids from 1st place down) or throws with v1's message for an admin. */
export function validate_result(format: Format, game: Game, order: readonly Id[]): readonly Id[] {
  const info = format.rounds[game.round - 1];
  if (!info) throw new TourneyError("unknown_round", "Unknown round");
  // v1 checked for a list at run time; JavaScript callers still need it.
  const isList: boolean = Array.isArray(order);
  if (!isList || order.length !== info.advance) {
    throw new TourneyError("wrong_count", `Expected ${info.advance} placement(s) for ${info.name}`);
  }
  if (new Set(order).size !== order.length) {
    throw new TourneyError("duplicate", "Duplicate teams in result");
  }
  for (const id of order) {
    if (!game.teams.includes(id)) {
      throw new TourneyError("not_in_game", "Team does not belong to this match");
    }
  }
  return order;
}

/**
 * The part of a finishing order a game records: its round's `advance` places, checked as
 * `validate_result` checks them. `order` may go on past them, down to every team of the game
 * (a scoring sheet keeps the whole order), each of the game's teams at most once.
 */
export function record_result(format: Format, game: Game, order: readonly Id[]): readonly Id[] {
  const info = format.rounds[game.round - 1];
  if (!info) throw new TourneyError("unknown_round", "Unknown round");
  const kept = validate_result(
    format,
    game,
    Array.isArray(order) ? order.slice(0, info.advance) : order,
  );
  if (new Set(order).size !== order.length) {
    throw new TourneyError("duplicate", "Duplicate teams in result");
  }
  if (!order.every((id) => game.teams.includes(id))) {
    throw new TourneyError("not_in_game", "Team does not belong to this match");
  }
  return kept;
}

/** Whether a reset round is due: the final's second team (the losers-bracket side) won it. */
function resetDue(format: Format, games: readonly Game[], final: number): boolean | null {
  const info = format.rounds[final - 1];
  const [, played = []] = groupsOf(games, final)[0] ?? [];
  if (!info || played.length === 0) return null;
  const winner = groupWinner(info, played);
  if (winner === null) return null;
  return winner !== played[0]?.teams[0];
}

/**
 * The next games: the next game of each open series of the current round, or, once every game
 * of it is decided, the next round's groups. Null while a game is unplayed, or when the run is
 * over. `entrant_ids` (seed order) are needed when a later round selects entrants (byes).
 */
export function next(
  format: Format,
  games: readonly Game[],
  rng: Rng,
  entrant_ids?: readonly Id[],
): NextGames | null {
  if (games.length === 0) return null;
  const round = Math.max(...games.map((g) => g.round));
  const info = format.rounds[round - 1];
  if (!info) throw new TourneyError("unknown_round", "Unknown round");
  if (games.some((g) => g.round === round && !g.result)) return null;
  if (info.series) {
    const { max_games } = info.series;
    const open = groupsOf(games, round).filter(
      ([, gs]) =>
        groupWinner(info, gs) === null && (max_games === undefined || gs.length < max_games),
    );
    if (open.length > 0) {
      return {
        round,
        games: open.map(([group, gs]) => ({ group, teams: [...(gs[0]?.teams ?? [])] })),
      };
    }
  }
  const following = format.rounds[round];
  if (!following) return null;
  if (following.reset && !resetDue(format, games, round)) return null;
  const groups = fill(round + 1, { format, games, entrants: entrant_ids }, rng);
  return { round: round + 1, games: groups.map((teams, group) => ({ group, teams })) };
}

/** The champion's id, or null until the last round is decided. An id of 0 is a champion. */
export function champion(format: Format, games: readonly Game[]): Id | null {
  const last = format.rounds.length;
  const info = format.rounds[last - 1];
  if (!info) return null;
  if (info.reset) {
    const due = resetDue(format, games, last - 1);
    if (due === null) return null;
    if (!due) {
      const final = format.rounds[last - 2];
      const played = groupsOf(games, last - 1)[0]?.[1] ?? [];
      return final ? groupWinner(final, played) : null;
    }
  }
  const played = groupsOf(games, last).find(([group]) => group === 0)?.[1] ?? [];
  return played.length ? groupWinner(info, played) : null;
}

/**
 * The winner of one match: the games of one group of one round (a series, or its one game), or
 * null while undecided. A caller scoring matches one at a time needs it, since `next` waits for
 * the whole round.
 */
export function group_winner(format: Format, games: readonly Game[]): Id | null {
  const first = games[0];
  const info = first && format.rounds[first.round - 1];
  if (!info) return null;
  return groupWinner(info, games);
}
