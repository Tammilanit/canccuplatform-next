/**
 * The hub's privacy export (contracts/README.md, Privacy; D16): everything the tournament holds on
 * the caller at this event, so each place the delete (privacy.ts) clears is shown here. The privacy
 * sweep (test/privacy-sweep.test.ts) fails on a place that holds the person and is not exported.
 */
import type { SqlClient } from "@lanstage/kit";
import { footageOfPerson } from "./footage.js";

export async function mine(c: SqlClient, user: string) {
  const q = async (sql: string) => (await c.query(sql, [user])).rows;
  return {
    registrations: await q(
      `SELECT session_id, name, state, added_by, registered_at FROM tournament_registrations WHERE user_id = $1 ORDER BY registered_at`,
    ),
    interests: await q(
      `SELECT session_id, created_at FROM tournament_interests WHERE user_id = $1 ORDER BY created_at`,
    ),
    join_requests: await q(
      `SELECT id, session_id, state, created_at, decided_at FROM tournament_join_requests WHERE user_id = $1 ORDER BY created_at`,
    ),
    results: await q(
      `SELECT session_id, rank, side_name, points_placing, awards, points, no_show, game_stats, sources
       FROM tournament_points WHERE user_id = $1 ORDER BY session_id, position`,
    ),
    game_names: await q(
      `SELECT game_key AS game, name, linked_at FROM tournament_game_names WHERE user_id = $1 ORDER BY game_key`,
    ),
    score_screens: await q(
      `SELECT id, session_id, match_id, source, state, created_at FROM tournament_screens
       WHERE uploaded_by_user_id = $1 ORDER BY created_at, id`,
    ),
    footage: await footageOfPerson(c, user),
    finalists: await q(
      `SELECT tournament_id, position, name, confirmed_at FROM tournament_finalists WHERE user_id = $1 ORDER BY tournament_id`,
    ),
    history: await q(
      `SELECT tournament_id, session_id, action, reason, at, data FROM tournament_history
       WHERE actor_user_id = $1 OR data->'user_ids' ? $1 ORDER BY at, id`,
    ),
    // The screens' presence data (#948): the lobby roster keeps names only, so the caller is
    // found there by the name they signed up with, as the delete does (privacy-walkers.ts).
    presence: await q(
      `SELECT s.id AS session_id,
         CASE WHEN s.lobby_roster->'present' ? r.name THEN 'present'
              WHEN s.lobby_roster->'missing' ? r.name THEN 'missing' END AS lobby,
         s.lobby_roster->>'captured_at' AS lobby_captured_at,
         (SELECT COALESCE(jsonb_agg(e), '[]'::jsonb) FROM jsonb_array_elements(s.not_in_voice) e
          WHERE e->>'user_id' = $1) AS not_in_voice
       FROM tournament_sessions s
       LEFT JOIN tournament_registrations r ON r.session_id = s.id AND r.user_id = $1
       WHERE s.lobby_roster->'present' ? r.name OR s.lobby_roster->'missing' ? r.name
          OR s.not_in_voice @> jsonb_build_array(jsonb_build_object('user_id', $1::text))
       ORDER BY s.starts_at, s.id`,
    ),
    // What the caller did as crew, where the row keeps who did it (the history has the rest).
    crew_actions: await q(
      `SELECT * FROM (
         SELECT 'join_request.decided' AS action, session_id, id AS ref, decided_at AS at
           FROM tournament_join_requests WHERE decided_by_user_id = $1
         UNION ALL SELECT DISTINCT 'finalists.confirmed', NULL, tournament_id, confirmed_at
           FROM tournament_finalists WHERE confirmed_by_user_id = $1
         UNION ALL SELECT 'photo.uploaded', NULL, id, created_at
           FROM tournament_photos WHERE uploaded_by_user_id = $1
         UNION ALL SELECT 'sheet.updated', session_id, match_id, updated_at
           FROM tournament_sheets WHERE updated_by_user_id = $1
         UNION ALL SELECT 'result.version', session_id, version::text, at
           FROM tournament_result_versions WHERE actor_user_id = $1
         UNION ALL SELECT 'reader_key.set', NULL, NULL, set_at
           FROM tournament_reader WHERE set_by_user_id = $1
         UNION ALL SELECT 'footage.decided', session_id, id, decided_at
           FROM tournament_footage WHERE decided_by_user_id = $1
       ) a ORDER BY at, action, ref`,
    ),
  };
}
