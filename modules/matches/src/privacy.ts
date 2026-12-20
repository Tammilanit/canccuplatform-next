/**
 * The hub's privacy page (contracts/README.md, Privacy): everything matches holds on the caller at
 * this event, and its deletion. A run that has started keeps the caller's slot, anonymised, so its
 * bracket and placements stay whole; a run still in set-up drops them.
 */
import type { SqlClient } from "@lanstage/kit";
import type { FastifyInstance } from "fastify";
import { signedIn } from "./http.js";
import type { AppDeps } from "./http.js";
import { bumpRevision } from "./store.js";
import type { Placement } from "./types.js";

const REMOVED = "Removed player";

async function mine(c: SqlClient, user: string) {
  const entrants = await c.query(
    `SELECT e.id, e.run_id, e.name, r.game_name, r.state, r.created_at FROM matches_entrants e
     JOIN matches_runs r ON r.tenant_id = e.tenant_id AND r.id = e.run_id WHERE e.user_id = $1 ORDER BY r.created_at`,
    [user],
  );
  const rosters = await c.query(
    `SELECT run_id, kind, captured_at, row FROM matches_rosters, jsonb_array_elements(rows) AS row
     WHERE row->'person'->>'user_id' = $1 ORDER BY captured_at`,
    [user],
  );
  const screenshots = await c.query(
    `SELECT id, run_id, match_id, file, source, state, created_at FROM matches_screenshots
     WHERE uploaded_by_user_id = $1 ORDER BY created_at`,
    [user],
  );
  const placements = await c.query(
    `SELECT id AS run_id, p AS placement FROM matches_runs, jsonb_array_elements(COALESCE(placements, '[]')) AS p
     WHERE p->'people' @> jsonb_build_array(jsonb_build_object('user_id', $1::text))`,
    [user],
  );
  // A request names everyone it moves or lists; the export keeps only the caller's entries.
  const requests = await c.query(
    `SELECT id, run_id, kind, state, sent_at, answered_at, payload, answer FROM matches_requests
     WHERE payload::text LIKE '%' || $1 || '%' OR answer::text LIKE '%' || $1 || '%' ORDER BY sent_at, id`,
    [user],
  );
  return {
    entrants: entrants.rows,
    requests: (requests.rows as (Record<string, unknown> & { payload: unknown; answer: unknown })[])
      .map(({ payload, answer, ...q }) => ({
        ...q,
        entries: [...entriesOf(payload, user), ...entriesOf(answer, user)],
      }))
      .filter((q) => q.entries.length > 0),
    rosters: rosters.rows,
    screenshots: screenshots.rows,
    placements: placements.rows,
  };
}

/** The smallest parts of `value` about `user`: an entry holding their person, or the person. */
function entriesOf(value: unknown, user: string): unknown[] {
  if (Array.isArray(value)) return value.flatMap((x) => entriesOf(x, user));
  if (typeof value !== "object" || value === null) return [];
  const o = value as Record<string, unknown>;
  if (o.user_id === user) return [o];
  if ((o.person as { user_id?: unknown } | undefined)?.user_id === user) return [o];
  return Object.values(o).flatMap((v) => entriesOf(v, user));
}

/** The same JSON with every person of `user` replaced by the removed one, ids gone. */
function scrub(value: unknown, user: string): unknown {
  if (Array.isArray(value)) return value.map((x) => scrub(x, user));
  if (typeof value !== "object" || value === null) return value;
  const o = value as Record<string, unknown>;
  if (o.user_id === user) return { user_id: null, discord_user_id: null, name: REMOVED };
  return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, scrub(v, user)]));
}

async function forget(c: SqlClient, user: string): Promise<void> {
  const runs = new Set<string>();
  const { rows } = await c.query(
    `SELECT e.id, e.run_id, r.state FROM matches_entrants e
     JOIN matches_runs r ON r.tenant_id = e.tenant_id AND r.id = e.run_id WHERE e.user_id = $1`,
    [user],
  );
  for (const e of rows as { id: string; run_id: string; state: string }[]) {
    runs.add(e.run_id);
    if (e.state === "setup") await c.query(`DELETE FROM matches_entrants WHERE id = $1`, [e.id]);
    else {
      await c.query(
        `UPDATE matches_entrants SET user_id = NULL, discord_user_id = NULL, name = $2 WHERE id = $1`,
        [e.id, REMOVED],
      );
    }
  }
  const rosters = await c.query(
    `SELECT id, run_id, rows FROM matches_rosters WHERE rows @> jsonb_build_array(jsonb_build_object('person', jsonb_build_object('user_id', $1::text)))`,
    [user],
  );
  for (const r of rosters.rows as {
    id: string;
    run_id: string;
    rows: { person: { user_id: string | null } }[];
  }[]) {
    runs.add(r.run_id);
    const kept = r.rows.filter((x) => x.person.user_id !== user);
    await c.query(`UPDATE matches_rosters SET rows = $2 WHERE id = $1`, [
      r.id,
      JSON.stringify(kept),
    ]);
  }
  // The bot's requests hold the caller's person, and a retry would send it again.
  const requests = await c.query(
    `SELECT id, run_id, payload, answer FROM matches_requests WHERE payload::text LIKE '%' || $1 || '%' OR answer::text LIKE '%' || $1 || '%'`,
    [user],
  );
  for (const q of requests.rows as {
    id: string;
    run_id: string;
    payload: unknown;
    answer: unknown;
  }[]) {
    runs.add(q.run_id);
    await c.query(`UPDATE matches_requests SET payload = $2, answer = $3 WHERE id = $1`, [
      q.id,
      JSON.stringify(scrub(q.payload, user)),
      q.answer === null ? null : JSON.stringify(scrub(q.answer, user)),
    ]);
  }
  await c.query(
    `DELETE FROM matches_screenshots WHERE uploaded_by_user_id = $1 AND state <> 'saved'`,
    [user],
  );
  await c.query(
    `UPDATE matches_screenshots SET uploaded_by_user_id = NULL, uploaded_by_name = NULL WHERE uploaded_by_user_id = $1`,
    [user],
  );
  const placed = await c.query(
    `SELECT id, placements FROM matches_runs WHERE placements @> jsonb_build_array(jsonb_build_object('people', jsonb_build_array(jsonb_build_object('user_id', $1::text))))`,
    [user],
  );
  for (const r of placed.rows as { id: string; placements: Placement[] }[]) {
    runs.add(r.id);
    const anonymous = r.placements.map((p) => ({
      ...p,
      people: p.people.map((x) =>
        x.user_id === user ? { user_id: null, discord_user_id: null, name: REMOVED } : x,
      ),
    }));
    await c.query(`UPDATE matches_runs SET placements = $2 WHERE id = $1`, [
      r.id,
      JSON.stringify(anonymous),
    ]);
  }
  for (const id of runs) await bumpRevision(c, id);
}

export function privacyRoutes(app: FastifyInstance, deps: AppDeps): void {
  app.get("/api/matches/me/export", async (request) => {
    const session = await signedIn(deps, request);
    return deps.db.tenant((c) => mine(c, session.userId));
  });
  // Allowed in every status of the event, archived included (contracts/README.md, Privacy).
  // Deleting twice deletes nothing more, so it needs no idempotency key.
  app.delete("/api/matches/me", async (request, reply) => {
    const session = await signedIn(deps, request);
    await deps.db.tenant((c) => forget(c, session.userId));
    return reply.status(204).send();
  });
}
