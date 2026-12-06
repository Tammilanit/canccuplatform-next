/**
 * The hub's privacy page (contracts/README.md, Privacy; D16): everything the tournament holds on
 * the caller at this event, and its deletion. Sign-ups to sessions not yet locked go (and the
 * runs' entrants with them); a locked or finished session keeps the caller's place, points and
 * finalist row as "Removed player", so counts, points and totals stay.
 */
import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import type { SqlClient } from "@canccu/kit";
import { signedIn, tenantOf } from "./http.js";
import type { AppDeps } from "./http.js";
import { lockedNow, syncEntrants } from "./sessions.js";
import { onSession } from "./store.js";
import type { SessionRow } from "./types.js";

const REMOVED = "Removed player";

async function mine(c: SqlClient, user: string) {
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
      `SELECT session_id, rank, side_name, points_placing, awards, points FROM tournament_points WHERE user_id = $1 ORDER BY session_id, position`,
    ),
    finalists: await q(
      `SELECT tournament_id, position, name, confirmed_at FROM tournament_finalists WHERE user_id = $1 ORDER BY tournament_id`,
    ),
    history: await q(
      `SELECT tournament_id, session_id, action, reason, at, data FROM tournament_history
       WHERE actor_user_id = $1 OR data->'user_ids' ? $1 ORDER BY at, id`,
    ),
  };
}

/** The same JSON with every person of `user` as the removed one, ids gone (the run, results). */
function scrub(value: unknown, user: string): unknown {
  if (Array.isArray(value)) return value.map((x) => scrub(x, user)).filter((x) => x !== user);
  if (typeof value !== "object" || value === null) return value;
  const o = value as Record<string, unknown>;
  if (o.user_id === user) return { ...o, user_id: null, discord_user_id: null, name: REMOVED };
  const out = Object.fromEntries(Object.entries(o).map(([k, v]) => [k, scrub(v, user)]));
  // A Result's own name is its side's: a solo player's is theirs.
  if (
    Array.isArray(o.people) &&
    o.team_id === null &&
    (o.people as { user_id?: unknown }[]).some((p) => p.user_id === user)
  )
    out.name = REMOVED;
  return out;
}

async function forget(deps: AppDeps, c: SqlClient, tenant: string, user: string): Promise<void> {
  const { rows } = await c.query(
    `SELECT DISTINCT s.id FROM tournament_sessions s LEFT JOIN tournament_registrations r ON r.tenant_id = s.tenant_id AND r.session_id = s.id
     WHERE r.user_id = $1 OR s.run::text LIKE '%' || $1 || '%' OR s.results::text LIKE '%' || $1 || '%'`,
    [user],
  );
  for (const { id } of rows as { id: string }[]) {
    await onSession(deps, c, id, { user_id: user, name: REMOVED }, async (w) => {
      const s: SessionRow = w.l.s;
      const held = w.l.registrations.some((r) => r.user_id === user);
      if (held && !lockedNow(s)) {
        await w.c.query(
          `DELETE FROM tournament_registrations WHERE session_id = $1 AND user_id = $2`,
          [s.id, user],
        );
        await syncEntrants(deps, w, tenant, `forget-${s.id}-${randomUUID()}`.slice(0, 64));
      } else if (held) {
        // The place stays counted; the person behind it does not.
        await w.c.query(
          `UPDATE tournament_registrations SET user_id = $3, discord_user_id = NULL, name = $4 WHERE session_id = $1 AND user_id = $2`,
          [s.id, user, `removed_${randomUUID()}`, REMOVED],
        );
      }
      // syncEntrants may have stored a newer run: scrub that one, not the copy loaded before it.
      const { rows: now } = await w.c.query(`SELECT run FROM tournament_sessions WHERE id = $1`, [
        s.id,
      ]);
      const run: unknown = (now[0] as { run: unknown } | undefined)?.run ?? null;
      await w.c.query(`UPDATE tournament_sessions SET run = $2, results = $3 WHERE id = $1`, [
        s.id,
        run === null ? null : JSON.stringify(scrub(run, user)),
        s.results === null ? null : JSON.stringify(scrub(s.results, user)),
      ]);
      for (const m of w.l.matches.filter((x) => x.results !== null))
        await w.c.query(`UPDATE tournament_matches SET results = $2 WHERE id = $1`, [
          m.id,
          JSON.stringify(scrub(m.results, user)),
        ]);
      w.touch();
    });
  }
  // A solo player's side is named after them; a team keeps its name.
  await c.query(
    `UPDATE tournament_points SET user_id = NULL, discord_user_id = NULL, name = $2,
       side_name = CASE WHEN team_id IS NULL THEN $2 ELSE side_name END WHERE user_id = $1`,
    [user, REMOVED],
  );
  await c.query(
    `UPDATE tournament_finalists SET user_id = NULL, discord_user_id = NULL, name = $2 WHERE user_id = $1`,
    [user, REMOVED],
  );
  // The history names the crew who acted and the ids a tie-break or finalists change recorded;
  // none of it outlives the person (contracts/README.md, Privacy).
  await c.query(
    `UPDATE tournament_history SET actor_user_id = NULL, actor_name = $2 WHERE actor_user_id = $1`,
    [user, REMOVED],
  );
  await c.query(
    `UPDATE tournament_history SET data = jsonb_set(data, '{user_ids}',
       (SELECT COALESCE(jsonb_agg(e), '[]'::jsonb) FROM jsonb_array_elements(data->'user_ids') e WHERE e <> to_jsonb($1::text)))
     WHERE jsonb_typeof(data->'user_ids') = 'array' AND data->'user_ids' ? $1`,
    [user],
  );
  await c.query(
    `UPDATE tournament_tournaments SET tie_break = (SELECT COALESCE(jsonb_agg(e), '[]'::jsonb) FROM jsonb_array_elements(tie_break) e WHERE e <> to_jsonb($1::text))
     WHERE tie_break ? $1`,
    [user],
  );
  await c.query(
    `UPDATE tournament_join_requests SET decided_by_user_id = NULL WHERE decided_by_user_id = $1`,
    [user],
  );
  await c.query(
    `UPDATE tournament_finalists SET confirmed_by_user_id = NULL WHERE confirmed_by_user_id = $1`,
    [user],
  );
  await c.query(
    `UPDATE tournament_photos SET uploaded_by_user_id = NULL WHERE uploaded_by_user_id = $1`,
    [user],
  );
  await c.query(`DELETE FROM tournament_interests WHERE user_id = $1`, [user]);
  await c.query(`DELETE FROM tournament_join_requests WHERE user_id = $1`, [user]);
}

export function privacyRoutes(app: FastifyInstance, deps: AppDeps): void {
  app.get("/api/tournament/me/export", async (request) => {
    const session = await signedIn(deps, request);
    return deps.db.tenant((c) => mine(c, session.userId));
  });
  // Allowed in every status of the event, archived included (contracts/README.md, Privacy).
  // Deleting twice deletes nothing more, so it needs no idempotency key.
  app.delete("/api/tournament/me", async (request, reply) => {
    const session = await signedIn(deps, request);
    const tenant = tenantOf(request).tenant_id;
    await deps.db.tenant((c) => forget(deps, c, tenant, session.userId));
    await deps.outbox.flush();
    return reply.status(204).send();
  });
}
