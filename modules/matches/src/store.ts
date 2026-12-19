/** Reading a run whole, and the small writes many places share. */
import { randomUUID } from "node:crypto";
import type { SqlClient } from "@lanstage/kit";
import type {
  Entrant,
  GameRow,
  MatchRow,
  RequestRow,
  RoomRow,
  RoundRow,
  Run,
  RunRow,
  StepRow,
  Team,
} from "./types.js";

export const newId = (prefix: string): string => `${prefix}_${randomUUID()}`;

/**
 * The run and everything in it, or null. With `lock`, the run's row is locked first: every write
 * to a run takes this lock, so two presses of one button are taken one after the other.
 */
export async function loadRun(c: SqlClient, id: string, lock = false): Promise<Run | null> {
  const found = await c.query(
    `SELECT * FROM matches_runs WHERE id = $1${lock ? " FOR UPDATE" : ""}`,
    [id],
  );
  const run = found.rows[0] as RunRow | undefined;
  if (run === undefined) return null;
  // bigint arrives as text from pg; the seed stays text in the API too (JSON numbers lose bits).
  const q = async <T>(sql: string): Promise<T[]> => (await c.query(sql, [id])).rows as T[];
  const entrants = await q<Entrant>(
    `SELECT id, user_id, discord_user_id, name, position FROM matches_entrants
     WHERE run_id = $1 ORDER BY position, id`,
  );
  const teamRows = await q<Omit<Team, "members">>(
    `SELECT id, number, name, formed_by FROM matches_teams WHERE run_id = $1 ORDER BY number, id`,
  );
  const members = await q<{ team_id: string; entrant_id: string; pinned: boolean }>(
    `SELECT m.team_id, m.entrant_id, m.pinned FROM matches_team_members m
     JOIN matches_entrants e ON e.tenant_id = m.tenant_id AND e.id = m.entrant_id
     WHERE m.run_id = $1 ORDER BY e.position, e.id`,
  );
  const teams: Team[] = teamRows.map((t) => ({
    ...t,
    members: members
      .filter((m) => m.team_id === t.id)
      .map((m) => ({ entrant_id: m.entrant_id, pinned: m.pinned })),
  }));
  const apart = (
    await q<{ a: string; b: string }>(
      `SELECT a, b FROM matches_keep_apart WHERE run_id = $1 ORDER BY a, b`,
    )
  ).map((p): [string, string] => [p.a, p.b]);
  const rounds = await q<RoundRow>(
    `SELECT number, seed::text AS seed, opened_at FROM matches_rounds WHERE run_id = $1 ORDER BY number`,
  );
  const matches = await q<MatchRow>(
    `SELECT id, round, grp, label, sides, state, runner_user_id, runner_name, runner_since, scored_at
     FROM matches_matches WHERE run_id = $1 ORDER BY round, grp`,
  );
  const games = await q<GameRow>(
    `SELECT g.match_id, g.number, g.result FROM matches_games g
     JOIN matches_matches m ON m.tenant_id = g.tenant_id AND m.id = g.match_id
     WHERE m.run_id = $1 ORDER BY m.round, m.grp, g.number`,
  );
  const steps = await q<StepRow>(
    `SELECT scope, step, position, state, taken_by_user_id, taken_by_name, taken_at
     FROM matches_steps WHERE run_id = $1 ORDER BY scope, position`,
  );
  const requests = await q<RequestRow>(
    `SELECT id, kind, match_id, payload, state, sent_at, answered_at, answer FROM matches_requests
     WHERE run_id = $1 ORDER BY seq`,
  );
  const rooms = await q<RoomRow>(
    `SELECT room_key, channel_id, name FROM matches_rooms WHERE run_id = $1 ORDER BY room_key`,
  );
  return {
    run,
    entrants,
    teams,
    apart,
    rounds,
    matches,
    games,
    steps,
    requests,
    rooms,
  };
}

/**
 * A run's matches' games, as the core reads them: only the places each round records. A game
 * may hold the whole order (#1083), and the core reads every team past them as a loser.
 */
export function coreGames(
  r: Run,
  only?: string,
): { round: number; group: number; teams: string[]; result: string[] }[] {
  const byId = new Map(r.matches.map((m) => [m.id, m]));
  return r.games
    .filter((g) => only === undefined || g.match_id === only)
    .map((g) => {
      const m = byId.get(g.match_id) as MatchRow;
      const advance = r.run.format?.rounds[m.round - 1]?.advance;
      return { round: m.round, group: m.grp, teams: m.sides, result: g.result.slice(0, advance) };
    });
}

export async function bumpRevision(c: SqlClient, id: string): Promise<void> {
  await c.query(`UPDATE matches_runs SET revision = revision + 1 WHERE id = $1`, [id]);
}

/** The entrants of each side: a team's members, or the entrant itself in solo play. */
export function sideMembers(r: Run, side: string): Entrant[] {
  const team = r.teams.find((t) => t.id === side);
  const ids = team ? team.members.map((m) => m.entrant_id) : [side];
  return r.entrants.filter((e) => ids.includes(e.id));
}

export const personOf = (e: Entrant) => ({
  user_id: e.user_id,
  discord_user_id: e.discord_user_id,
  name: e.name,
});
