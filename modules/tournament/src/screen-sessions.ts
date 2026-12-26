/**
 * The screens' read beyond the phase (#1495; contracts/tournament.md, The screens' read): the
 * sessions a countdown may name, with their game and teams (L9); the sessions cancelled or
 * postponed a moment ago, which the screens strike through (E8); and when a tournament's
 * standings were last corrected, which the screens mark quietly (E7). Screen decides how long
 * each shows; these are the facts with their times.
 */
import type { SqlClient } from "@lanstage/kit";
import type { standingsOf } from "./points.js";
import type { Loaded } from "./store.js";
import type { SessionRow } from "./types.js";
import { isBracket, sessionName, sessionView } from "./views.js";

type Standings = Awaited<ReturnType<typeof standingsOf>>;

/** How long a cancelled or postponed session stays in the read: past any screen's strike. */
const STRUCK_MS = 10 * 60_000;

/** The window's sessions still to be played or being played, for a countdown to its agenda item. */
export function countdownSessions(sessions: readonly Loaded[]) {
  return sessions
    .filter((l) => l.s.status !== "finished")
    .map((l) => {
      const v = sessionView(l);
      return {
        id: v.id,
        tournament_id: v.tournament_id,
        game: v.game,
        team_size: l.s.settings.team_size,
        players: v.registered_count,
        teams_left: v.teams_left,
      };
    });
}

type StruckRow = SessionRow & { action: string; at: Date; data: { minutes?: number } };

/**
 * Each session cancelled or postponed in the last ten minutes while it was still ahead, its
 * latest change only: `was_starts_at` is its start before the change. A postponement moves it
 * later and keeps it within the read's window (`windowMs` from `now`): a Test Cup's hold a week
 * ahead and its put-back (test-run/hold.ts) are no postponement anyone should see struck.
 */
export async function struckSessions(c: SqlClient, now: Date, windowMs: number) {
  const { rows } = await c.query(
    `SELECT DISTINCT ON (h.session_id) s.*, h.action, h.at, h.data
     FROM tournament_history h JOIN tournament_sessions s ON s.id = h.session_id
     WHERE h.action IN ('session.cancelled', 'session.delayed') AND h.at > $1 AND h.at <= $2
     ORDER BY h.session_id, h.at DESC`,
    [new Date(now.getTime() - STRUCK_MS), now],
  );
  return (rows as unknown as StruckRow[])
    .map((r) => {
      const starts = new Date(r.starts_at).getTime();
      const cancelled = r.action === "session.cancelled";
      const minutes = r.data.minutes ?? 0;
      const was = cancelled ? starts : starts - minutes * 60_000;
      const later = minutes > 0 && starts <= now.getTime() + windowMs;
      return { r, was, cancelled, later };
    })
    .filter(
      ({ r, was, cancelled, later }) =>
        was > new Date(r.at).getTime() && (cancelled ? r.status === "cancelled" : later),
    ) // prettier-ignore
    .sort((a, b) => new Date(a.r.at).getTime() - new Date(b.r.at).getTime())
    .map(({ r, was, cancelled }) => ({
      id: r.id,
      tournament_id: r.tournament_id,
      name: sessionName(r),
      game: { id: r.game_id, name: r.game_name },
      state: cancelled ? "cancelled" : "postponed",
      at: new Date(r.at).toISOString(),
      starts_at: new Date(r.starts_at).toISOString(),
      was_starts_at: new Date(was).toISOString(),
    }));
}

/**
 * When the tournament's standings were last corrected: a result's later version (a correction or
 * a new points table), the final's aside, as it moves no standings. Null: never, or a session's
 * first result came after it (#1514): those standings are news, not the correction's.
 */
export async function correctedAt(c: SqlClient, tournamentId: string): Promise<string | null> {
  const { rows } = await c.query(
    `SELECT max(v.at) FILTER (WHERE v.version > 1) AS at,
            max(v.at) FILTER (WHERE v.version = 1) AS scored
     FROM tournament_result_versions v
     JOIN tournament_sessions s ON s.id = v.session_id
     WHERE s.tournament_id = $1 AND NOT s.is_final`,
    [tournamentId],
  );
  const row = rows[0] as { at: Date | null; scored: Date | null } | undefined;
  const at = row?.at ?? null;
  if (at === null || (row?.scored != null && row.scored > at)) return null;
  return new Date(at).toISOString();
}

/**
 * The session a tournament's boxes are about: its running one (a bracket first, whose rounds the
 * progress follows while one is played), else its latest heat played.
 */
export function aboutOf(sessions: readonly Loaded[]) {
  const locked = sessions.filter((l) => l.s.run?.state === "locked");
  const running = locked.find((l) => isBracket(l.s)) ?? locked[0];
  const latest = [...sessions].reverse().find((l) => l.s.status === "finished" && !l.s.is_final);
  return { running, latest };
}

/** The standings' first ten, with when they were last corrected (#1495, E7). */
export async function leaderboardOf(
  c: SqlClient,
  shown: Loaded | undefined,
  standings: Standings | undefined,
) {
  // prettier-ignore
  if (shown === undefined || standings === undefined || standings.length === 0) return null;
  return {
    title: `${shown.t.name} standings`,
    // The cup's name apart, so a screen heads the box in its language (#1606).
    cup: shown.t.name,
    tournament_id: shown.s.tournament_id,
    rows: standings.slice(0, 10).map((r) => ({
      rank: r.rank,
      name: r.person.name,
      points: r.points,
      is_finalist: r.is_finalist,
    })),
    corrected_at: await correctedAt(c, shown.s.tournament_id),
  };
}
