/** A session's result versions (D7): Score ready is version 1, each correction the next. */
import type { SqlClient } from "@lanstage/kit";
import type { Actor } from "./types.js";

/** Keeps `results` as the session's next version and answers its number. */
export async function keepVersion(
  c: SqlClient,
  sessionId: string,
  results: unknown,
  o: { reason: string | null; actor: Actor; at: Date },
): Promise<number> {
  const { rows } = await c.query(
    `UPDATE tournament_sessions SET result_version = result_version + 1 WHERE id = $1 RETURNING result_version`,
    [sessionId],
  );
  const version = (rows[0] as { result_version: number }).result_version;
  await c.query(
    `INSERT INTO tournament_result_versions (session_id, version, results, reason, actor_user_id, actor_name, at)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [sessionId, version, JSON.stringify(results), o.reason, o.actor.user_id, o.actor.name, o.at],
  );
  return version;
}
