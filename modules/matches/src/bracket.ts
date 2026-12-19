/**
 * The run's play through the core, in-process: the format built and frozen at Lock with its seed
 * (D18), each round drawn or filled from the results by the core, a match's games checked by it,
 * and the final placements from its bands. Solo over several rounds sums or averages the places
 * itself: the core's heats over rounds are the Games track's (out of scope there).
 */
import { randomInt } from "node:crypto";
import {
  bands,
  build_format,
  champion,
  draw,
  next,
  rng_from_seed,
  TourneyError,
  record_result,
  type Format,
  type Template,
} from "@lanstage/tourney-core";
import type { Work } from "./act.js";
import { conflict, invalid } from "./errors.js";
import { isBracket } from "./settings.js";
import { insertMatchSteps } from "./steps.js";
import { checkTeamsMade } from "./teams.js";
import { coreGames, newId, personOf, sideMembers } from "./store.js";
import { seedOrder, strengths } from "./strength.js";
import type { MatchRow, Placement, Run, Settings } from "./types.js";
import { winnerOf } from "./view.js";

export const newSeed = (): number => randomInt(0, 2 ** 31);

/** The core's template for a run of `sides` sides; without one, a single match of them all. */
export function templateFor(s: Settings, sides: number): Template {
  const best = { best_of: s.best_of, final_best_of: s.final_best_of };
  switch (s.template) {
    case "single_elimination":
      return { kind: "single_elimination", ...best, third_place: s.third_place };
    case "double_elimination":
      return { kind: "double_elimination", ...best, reset: s.reset_final };
    case "heat":
      return { kind: "heat", best_of: s.best_of };
    case null:
      // Two sides are one two-sided match: the core's two-team bracket is exactly that.
      return sides === 2
        ? { kind: "single_elimination", best_of: s.best_of, final_best_of: s.best_of }
        : { kind: "heat", best_of: s.best_of };
  }
}

function buildFormat(s: Settings, sides: number): Format {
  try {
    return build_format(templateFor(s, sides), sides);
  } catch (err) {
    if (err instanceof TourneyError) throw conflict("bad_format", err.message);
    throw err;
  }
}

/** The run's sides: its teams, or its entrants in solo play. */
export function sidesOf(r: Run): { id: string; members: string[] }[] {
  if (r.run.settings.team_size === 1) return r.entrants.map((e) => ({ id: e.id, members: [e.id] }));
  return r.teams.map((t) => ({ id: t.id, members: t.members.map((m) => m.entrant_id) }));
}

/** The crew's seed order (D13: they may reorder), checked against the run's sides. */
export function checkSeeding(r: Run, order: string[]): void {
  const ids = sidesOf(r).map((s) => s.id);
  if (
    order.length !== ids.length ||
    new Set(order).size !== ids.length ||
    !order.every((x) => ids.includes(x))
  ) {
    throw invalid("side_ids", "must list every side of the run once");
  }
}

const labelOf = (format: Format, round: number, group: number, groups: number) => {
  const name = format.rounds[round - 1]?.name ?? `Round ${round}`;
  return groups > 1 ? `${name} · ${group + 1}` : name;
};

async function addMatches(
  w: Work,
  format: Format,
  round: number,
  groups: string[][],
  state: MatchRow["state"],
) {
  const ids: string[] = [];
  for (const [group, sides] of groups.entries()) {
    const id = newId("mt");
    await w.c.query(
      `INSERT INTO matches_matches (run_id, id, round, grp, label, sides, state) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        w.r.run.id,
        id,
        round,
        group,
        labelOf(format, round, group, groups.length),
        JSON.stringify(sides),
        state,
      ],
    );
    if (isBracket(w.r.run.settings)) await insertMatchSteps(w.c, w.r.run.id, id);
    ids.push(id);
  }
  return ids;
}

/**
 * Lock: the format built for the sides there are and frozen with the seed, the seed order (the
 * crew's, else from earlier results, else random), and round 1 drawn. Its matches start.
 */
export async function lock(w: Work): Promise<string[]> {
  const r = w.r;
  const sides = sidesOf(r);
  const limit = r.run.settings.team_limit;
  if (r.run.settings.team_size > 1) {
    checkTeamsMade(r);
    if (r.teams.some((t) => t.members.length < r.run.settings.team_size)) {
      throw conflict("teams_incomplete", "Every team needs its full size.");
    }
  }
  if (sides.length < 2) throw conflict("too_few_sides", "A run needs two sides or more.");
  if (limit !== null && sides.length > limit)
    throw conflict("over_limit", `At most ${limit} sides.`);
  const format = buildFormat(r.run.settings, sides.length);
  const seed = newSeed();
  const rng = rng_from_seed(seed);
  // The crew's order may predate an entrant sync or a team re-roll: it holds only while it
  // names exactly the sides there are now.
  const ids = new Set(sides.map((s) => s.id));
  const crew = r.run.seeding;
  const order =
    crew !== null && crew.length === ids.size && crew.every((x) => ids.has(x))
      ? crew
      : seedOrder(sides, await strengths(w.c, r), rng);
  const groups = draw(format, order, rng) as string[][];
  await w.c.query(
    `UPDATE matches_runs SET state = 'locked', format = $2, seed = $3, seeding = $4, locked_at = $5 WHERE id = $1`,
    [r.run.id, JSON.stringify(format), seed, JSON.stringify(order), w.now],
  );
  await w.c.query(
    `INSERT INTO matches_rounds (run_id, number, seed, opened_at) VALUES ($1, 1, $2, $3)`,
    [r.run.id, seed, w.now],
  );
  return addMatches(w, format, 1, groups, "playing");
}

/** Next round: filled from the results by the core, with its own stored seed. */
export async function nextRound(w: Work): Promise<{ number: number; ids: string[] }> {
  const r = w.r;
  const format = r.run.format as Format;
  const last = r.rounds.at(-1);
  if (r.run.state !== "locked" || last === undefined)
    throw conflict("run_not_locked", "Lock the run first.");
  if (r.matches.some((m) => m.round === last.number && m.state !== "scored")) {
    throw conflict("round_not_scored", "Every match of the round must be scored first.");
  }
  const seed = newSeed();
  const following = next(format, coreGames(r), rng_from_seed(seed), r.run.seeding ?? undefined);
  if (following === null || following.round <= last.number) {
    throw conflict("no_next_round", "The bracket is decided: Score ready.");
  }
  await w.c.query(
    `INSERT INTO matches_rounds (run_id, number, seed, opened_at) VALUES ($1, $2, $3, $4)`,
    [r.run.id, following.round, seed, w.now],
  );
  const groups = following.games.map((g) => g.teams as string[]);
  return {
    number: following.round,
    ids: await addMatches(w, format, following.round, groups, "waiting"),
  };
}

/** A match is decided: its series or game has a winner, or each solo round was played. */
export function decided(r: Run, m: MatchRow): boolean {
  if (r.run.mode === "solo_rounds") {
    return r.games.filter((g) => g.match_id === m.id).length >= r.run.settings.rounds;
  }
  return winnerOf(r, m) !== null;
}

/**
 * Records a game's finishing order (ids from 1st place down), checked by the core: the places
 * its round records (a bracket match's winner), and the rest, if sent, the match's sides once
 * each (#1083: tournament's scoring sheet sends every side).
 */
export function checkGame(r: Run, m: MatchRow, result: string[], replacing: boolean): void {
  if (m.state === "waiting") throw conflict("match_not_started", "The match has not started.");
  if (m.state === "scored") throw conflict("match_scored", "The match is scored.");
  if (!replacing && decided(r, m)) throw conflict("match_decided", "The match is decided.");
  if (r.run.mode === "solo_rounds") {
    // A player who left mid-session is simply not in the later games (E8).
    if (
      result.length === 0 ||
      new Set(result).size !== result.length ||
      !result.every((x) => m.sides.includes(x))
    ) {
      throw invalid("result", "lists players of this match once each");
    }
    return;
  }
  try {
    record_result(
      r.run.format as Format,
      { round: m.round, group: m.grp, teams: m.sides, result: null },
      result,
    );
  } catch (err) {
    if (err instanceof TourneyError) throw invalid("result", err.message);
    throw err;
  }
}

const placementOf = (r: Run, side: string, place: number | null): Placement => {
  const members = sideMembers(r, side);
  return {
    place,
    side_id: side,
    team_id: r.teams.some((t) => t.id === side) ? side : null,
    entrant_ids: members.map((e) => e.id),
    people: members.map(personOf),
  };
};

/** Solo over several rounds: places summed or averaged (a missed game counts as last + 1). */
function soloPlaces(r: Run): Placement[] {
  const m = r.matches[0] as MatchRow;
  const games = r.games.filter((g) => g.match_id === m.id);
  const scores = m.sides.map((side) => {
    const places = games.map((g) => (g.result.includes(side) ? g.result.indexOf(side) + 1 : null));
    const played = places.filter((p): p is number => p !== null);
    const score =
      r.run.settings.solo_scoring === "average"
        ? played.reduce((a, p) => a + p, 0) / Math.max(1, played.length)
        : places.reduce<number>((a, p, i) => a + (p ?? (games[i]?.result.length ?? 0) + 1), 0);
    return { side, score: played.length === 0 ? Infinity : score };
  });
  scores.sort((a, b) => a.score - b.score);
  // Ties share the place, and the next place is skipped (1, 1, 3).
  return scores.map((s) =>
    placementOf(r, s.side, scores.findIndex((x) => x.score === s.score) + 1),
  );
}

/** The run's final placements: the core's bands (1 the champion), or the solo sums. */
export function placements(r: Run): Placement[] {
  if (r.run.mode === "solo_rounds") return soloPlaces(r);
  const format = r.run.format as Format;
  const order = r.run.seeding ?? [];
  return bands(format, coreGames(r), order).map((b) => placementOf(r, b.id as string, b.band));
}

/** The whole run is decided: Score ready may be taken. */
export function runDecided(r: Run): boolean {
  if (r.run.format === null) return false;
  if (r.run.mode === "solo_rounds") return r.matches.every((m) => decided(r, m));
  return champion(r.run.format, coreGames(r)) !== null;
}
