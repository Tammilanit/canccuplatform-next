/**
 * Season points and standings (contracts/tournament.md, Season points and standings): a finished
 * run's placements through the tournament's points table (D2), the standings by D3's chain, and
 * the recalculation when the lead changes the table after publishing.
 */
import { points as pointsOf, standings } from "@canccu/tourney-core";
import type { SqlClient } from "@canccu/kit";
import type { AppDeps } from "./http.js";
import { mustTournament } from "./store.js";
import type { Actor, Person, PointsTable, RunPlacement, RunView } from "./types.js";

/** D3: points, then more first places, then more sessions played, then the tie-break game. */
const CHAIN = ["points", "firsts", "played", "tie_break"] as const;
const TOP = 10;

interface PointsRow {
  session_id: string;
  position: number;
  user_id: string | null;
  discord_user_id: string | null;
  name: string;
  rank: number | null;
  team_id: string | null;
  side_name: string;
  points_placing: number;
  awards: { id: string; name: string; points: number }[];
  points: number;
}

const placing = (table: PointsTable, place: number | null) =>
  pointsOf({ ranks: table.ranks, rest: table.rest, no_show: table.no_show }, place);

/** The catalogue's Results of a session, one per placement, from its points rows. */
export function resultsOf(rows: PointsRow[]) {
  const sides = new Map<string, PointsRow[]>();
  for (const r of rows) {
    const k = `${String(r.rank)}|${r.team_id ?? r.side_name}|${r.team_id === null ? r.position : ""}`;
    sides.set(k, [...(sides.get(k) ?? []), r]);
  }
  return [...sides.values()].map((group) => {
    const first = group[0] as PointsRow;
    const people: Person[] = group.map((r) => ({
      user_id: r.user_id,
      discord_user_id: r.discord_user_id,
      name: r.name,
    }));
    return {
      rank: first.rank,
      team_id: first.team_id,
      name: first.side_name,
      user_ids: people.map((p) => p.user_id).filter((u): u is string => u !== null),
      people,
      points: first.points,
      points_placing: first.points_placing,
      awards: first.awards,
    };
  });
}

export async function pointsRows(c: SqlClient, sessionId: string): Promise<PointsRow[]> {
  const { rows } = await c.query(
    `SELECT * FROM tournament_points WHERE session_id = $1 ORDER BY rank NULLS LAST, position`,
    [sessionId],
  );
  return rows as unknown as PointsRow[];
}

const sideName = (run: RunView, p: RunPlacement): string =>
  run.teams.find((t) => t.id === p.team_id)?.name ?? p.people.map((x) => x.name).join(", ");

/**
 * A settled run's placements as season points: each person of each placement gets the table's
 * points for the place (a place null is "took part": `rest`). Answers the session's Results.
 */
export async function settlePoints(
  c: SqlClient,
  sessionId: string,
  table: PointsTable,
  run: RunView,
) {
  await c.query(`DELETE FROM tournament_points WHERE session_id = $1`, [sessionId]);
  let position = 0;
  const ordered = [...(run.placements ?? [])].sort(
    (a, b) => (a.place ?? Infinity) - (b.place ?? Infinity),
  );
  for (const p of ordered) {
    const pts = placing(table, p.place);
    for (const person of p.people) {
      position += 1;
      await c.query(
        `INSERT INTO tournament_points (session_id, position, user_id, discord_user_id, name, rank, team_id, side_name, points_placing, points)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $9)`,
        [
          sessionId,
          position,
          person.user_id,
          person.discord_user_id,
          person.name,
          p.place,
          p.team_id,
          sideName(run, p),
          pts,
        ],
      );
    }
  }
  return resultsOf(await pointsRows(c, sessionId));
}

export interface StandingRow {
  rank: number;
  tied: boolean;
  person: Person;
  points: number;
  firsts: number;
  played: number;
  is_finalist: boolean;
}

/** The tournament's standings; the final does not count, and names are always shown (L13). */
export async function standingsOf(
  c: SqlClient,
  tournamentId: string,
  o: { withoutLast?: boolean } = {},
): Promise<StandingRow[]> {
  const t = await mustTournament(c, tournamentId);
  // The standings as they were before the latest finished session: the trend arrows' other end.
  const skip =
    o.withoutLast !== true
      ? null
      : ((
          (
            await c.query(
              `SELECT id FROM tournament_sessions WHERE tournament_id = $1 AND status = 'finished' AND NOT is_final ORDER BY starts_at DESC, id DESC LIMIT 1`,
              [tournamentId],
            )
          ).rows[0] as { id: string } | undefined
        )?.id ?? null);
  const { rows } = await c.query(
    `SELECT p.user_id, p.discord_user_id, p.name, p.rank, p.points FROM tournament_points p
     JOIN tournament_sessions s ON s.tenant_id = p.tenant_id AND s.id = p.session_id
     WHERE s.tournament_id = $1 AND s.status = 'finished' AND NOT s.is_final AND p.user_id IS NOT NULL
       AND ($2::text IS NULL OR s.id <> $2)
     ORDER BY s.starts_at, p.position`,
    [tournamentId, skip],
  );
  const finalists = await c.query(
    `SELECT user_id FROM tournament_finalists WHERE tournament_id = $1 AND user_id IS NOT NULL`,
    [tournamentId],
  );
  const chosen = new Set((finalists.rows as { user_id: string }[]).map((r) => r.user_id));
  const people = new Map<string, Person>();
  const entries = new Map<string, { points: number; place: number | null }[]>();
  for (const r of rows as unknown as (Person & {
    user_id: string;
    rank: number | null;
    points: number;
  })[]) {
    people.set(r.user_id, { user_id: r.user_id, discord_user_id: r.discord_user_id, name: r.name });
    entries.set(r.user_id, [
      ...(entries.get(r.user_id) ?? []),
      { points: r.points, place: r.rank },
    ]);
  }
  const ranked = standings(
    [...entries].map(([id, e]) => ({ id, entries: e })),
    CHAIN,
    { tie_break_order: t.tie_break },
  );
  return ranked.map((s) => ({
    rank: s.rank,
    tied: s.tied,
    person: people.get(String(s.id)) as Person,
    points: s.points,
    firsts: s.firsts,
    played: s.played,
    is_finalist: chosen.has(String(s.id)),
  }));
}

/** The standings moved: a new leaderboard version and its top ten for the screens. */
export async function leaderboardChanged(
  deps: Pick<AppDeps, "outbox">,
  c: SqlClient,
  tournamentId: string,
): Promise<void> {
  const { rows } = await c.query(
    `UPDATE tournament_tournaments SET leaderboard_version = leaderboard_version + 1 WHERE id = $1 RETURNING leaderboard_version`,
    [tournamentId],
  );
  const version = (rows[0] as { leaderboard_version: number }).leaderboard_version;
  const top = (await standingsOf(c, tournamentId)).slice(0, TOP).map((s) => ({
    rank: s.rank,
    person: s.person,
    points: s.points,
    is_finalist: s.is_finalist,
  }));
  await deps.outbox.add(
    c,
    "tournament.leaderboard.changed",
    { tournament_id: tournamentId, leaderboard_version: version, top },
    { version: 1 },
  );
}

/** A new points table: every finished session's points again, each change a correction (D2, D7). */
export async function recalculate(
  deps: Pick<AppDeps, "outbox">,
  c: SqlClient,
  tournamentId: string,
  actor: Actor,
  reason: string,
): Promise<void> {
  const t = await mustTournament(c, tournamentId);
  const { rows } = await c.query(
    `SELECT id FROM tournament_sessions WHERE tournament_id = $1 AND status = 'finished' ORDER BY starts_at`,
    [tournamentId],
  );
  for (const { id } of rows as { id: string }[]) {
    const before = JSON.stringify(resultsOf(await pointsRows(c, id)));
    for (const r of await pointsRows(c, id)) {
      const pts = placing(t.settings.points, r.rank);
      const awards = r.awards.reduce((sum, a) => sum + a.points, 0);
      await c.query(
        `UPDATE tournament_points SET points_placing = $3, points = $4 WHERE session_id = $1 AND position = $2`,
        [id, r.position, pts, pts + awards],
      );
    }
    const results = resultsOf(await pointsRows(c, id));
    if (JSON.stringify(results) === before) continue;
    await c.query(`UPDATE tournament_sessions SET results = $2 WHERE id = $1`, [
      id,
      JSON.stringify(results),
    ]);
    const { rows: last } = await c.query(
      `SELECT id FROM tournament_matches WHERE session_id = $1 ORDER BY round DESC, label DESC LIMIT 1`,
      [id],
    );
    await deps.outbox.add(
      c,
      "tournament.result.corrected",
      {
        session_id: id,
        match_id: (last[0] as { id: string } | undefined)?.id ?? null,
        results,
        reason,
        actor_user_id: actor.user_id,
      },
      { version: 1 },
    );
  }
  await leaderboardChanged(deps, c, tournamentId);
}
