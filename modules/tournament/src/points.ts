/**
 * Season points and standings (contracts/tournament.md, Season points and standings): a finished
 * run's placements through the tournament's points table (D2), the standings by D3's chain, and
 * the recalculation when the lead changes the table after publishing.
 */
import { points as pointsOf, standings } from "@lanstage/tourney-core";
import type { SqlClient } from "@lanstage/kit";
import type { AppDeps } from "./http.js";
import { mustTournament } from "./store.js";
import { keepVersion } from "./versions.js";
import type { Actor, Person, PointsTable } from "./types.js";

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
  awards: { id: string; name: string; points: number; reason?: string }[];
  points: number;
  game_stats: Record<string, number>;
  sources: { registered: boolean; voice: boolean | null; screenshot: boolean | null } | null;
  no_show: boolean;
}

const placing = (table: PointsTable, place: number | null) =>
  pointsOf({ ranks: table.ranks, rest: table.rest, no_show: table.no_show }, place);

/**
 * The catalogue's Results of a session, one per placement, from its points rows. `players` holds
 * each person's own total, awards, game stats and sources (gap 17): in a team the awards are a
 * player's own, so the Result's `points` is the side's placing points plus the awards of a solo
 * player, and its `awards` every award of its players (each player's own are in `players`).
 */
export function resultsOf(rows: PointsRow[]) {
  const sides = new Map<string, PointsRow[]>();
  for (const r of rows) {
    const k = `${String(r.rank)}|${String(r.no_show)}|${r.team_id ?? r.side_name}|${r.team_id === null ? r.position : ""}`;
    sides.set(k, [...(sides.get(k) ?? []), r]);
  }
  return [...sides.values()].map((group) => {
    const first = group[0] as PointsRow;
    // A correction and a session settled before #1090 store awards without a reason; the
    // contract promises one, "" without a crew line.
    const awards = (r: PointsRow) => r.awards.map((a) => ({ ...a, reason: a.reason ?? "" }));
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
      points: group.length === 1 ? first.points : first.points_placing,
      points_placing: first.points_placing,
      awards: group.flatMap(awards),
      no_show: first.no_show,
      players: group.map((r, i) => ({
        person: people[i] as Person,
        points: r.points,
        awards: awards(r),
        game_stats: r.game_stats,
        sources: r.sources,
      })),
    };
  });
}

export async function pointsRows(c: SqlClient, sessionId: string): Promise<PointsRow[]> {
  const { rows } = await c.query(
    `SELECT * FROM tournament_points WHERE session_id = $1 ORDER BY rank NULLS LAST, no_show, position`,
    [sessionId],
  );
  return rows as unknown as PointsRow[];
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

/** A session's points not saved yet: the scoring page's preview (design section 7). */
export interface ExtraEntry {
  person: Person & { user_id: string };
  points: number;
  place: number | null;
}

/**
 * The tournament's standings; the final does not count, and names are always shown (L13).
 * `without` leaves one session out (the standings before it), `extra` adds unsaved entries.
 */
export async function standingsOf(
  c: SqlClient,
  tournamentId: string,
  o: { withoutLast?: boolean; without?: string | string[]; extra?: ExtraEntry[] } = {},
): Promise<StandingRow[]> {
  const t = await mustTournament(c, tournamentId);
  // The standings as they were before the latest finished session: the trend arrows' other end.
  const skip =
    o.without !== undefined
      ? o.without
      : o.withoutLast !== true
        ? null
        : ((
            (
              await c.query(
                `SELECT id FROM tournament_sessions WHERE tournament_id = $1 AND status = 'finished' AND NOT is_final ORDER BY starts_at DESC, id DESC LIMIT 1`,
                [tournamentId],
              )
            ).rows[0] as { id: string } | undefined
          )?.id ?? null);
  // Several sessions left out at once: the screens' climber reads the standings before the evening.
  const skipped = skip === null ? [] : Array.isArray(skip) ? skip : [skip];
  const { rows } = await c.query(
    `SELECT p.user_id, p.discord_user_id, p.name, p.rank, p.points FROM tournament_points p
     JOIN tournament_sessions s ON s.tenant_id = p.tenant_id AND s.id = p.session_id
     WHERE s.tournament_id = $1 AND s.status = 'finished' AND NOT s.is_final AND p.user_id IS NOT NULL
       AND NOT (s.id = ANY($2::text[]))
     ORDER BY s.starts_at, p.position`,
    [tournamentId, skipped],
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
  for (const e of o.extra ?? []) {
    people.set(e.person.user_id, e.person);
    entries.set(e.person.user_id, [
      ...(entries.get(e.person.user_id) ?? []),
      { points: e.points, place: e.place },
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

/**
 * The standings moved: a new leaderboard version and its top ten for the screens. `corrected`: a
 * result corrected or a new points table, which the screens take quietly (#1495, E7).
 */
export async function leaderboardChanged(
  deps: Pick<AppDeps, "outbox">,
  c: SqlClient,
  tournamentId: string,
  corrected = false,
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
    { tournament_id: tournamentId, leaderboard_version: version, top, corrected },
    { version: 1 },
  );
}

/** A new points table: every finished session's points again, each change a correction (D2, D7). */
export async function recalculate(
  deps: Pick<AppDeps, "outbox" | "now">,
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
      const pts = r.no_show ? t.settings.points.no_show : placing(t.settings.points, r.rank);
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
    const version = await keepVersion(c, id, results, { reason, actor, at: deps.now() });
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
        version,
      },
      { version: 1 },
    );
  }
  await leaderboardChanged(deps, c, tournamentId, true);
}
