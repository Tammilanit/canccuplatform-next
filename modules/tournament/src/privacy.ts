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
import { forgetPresence } from "./where-to-go.js";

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
  await forgetPresence(c, user);
  const { rows } = await c.query(
    `SELECT DISTINCT s.id FROM tournament_sessions s LEFT JOIN tournament_registrations r ON r.tenant_id = s.tenant_id AND r.session_id = s.id
     WHERE r.user_id = $1 OR s.run::text LIKE '%' || $1 || '%' OR s.results::text LIKE '%' || $1 || '%' OR s.reveal::text LIKE '%' || $1 || '%'`,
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
      await w.c.query(
        `UPDATE tournament_sessions SET run = $2, results = $3, reveal = $4 WHERE id = $1`,
        [
          s.id,
          run === null ? null : JSON.stringify(scrub(run, user)),
          s.results === null ? null : JSON.stringify(scrub(s.results, user)),
          s.reveal === null ? null : JSON.stringify(scrub(s.reveal, user)),
        ],
      );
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
  await forgetScoring(c, user);
  await c.query(`DELETE FROM tournament_interests WHERE user_id = $1`, [user]);
  await c.query(`DELETE FROM tournament_join_requests WHERE user_id = $1`, [user]);
}

/**
 * Scoring's part (#128): the in-game names go; a score screen stays with its match's result, its
 * sender removed; the sheets' and the result versions' people become the removed one.
 */
async function forgetScoring(c: SqlClient, user: string): Promise<void> {
  await c.query(`DELETE FROM tournament_game_names WHERE user_id = $1`, [user]);
  await c.query(
    `UPDATE tournament_screens SET uploaded_by_user_id = NULL, uploaded_by_name = $2 WHERE uploaded_by_user_id = $1`,
    [user, REMOVED],
  );
  await c.query(
    `UPDATE tournament_reader SET set_by_user_id = NULL, set_by_name = NULL WHERE set_by_user_id = $1`,
    [user],
  );
  await c.query(
    `UPDATE tournament_sheets SET updated_by_user_id = NULL WHERE updated_by_user_id = $1`,
    [user],
  );
  // A walk-in's row is keyed by their user id; the key goes with it. Each removed walk-in gets a
  // number of their own, the same in every sheet, so two of them never merge into one row (a
  // sheet's rows are a map by key) and a bracket's rounds still add up to one entry.
  const taken = await c.query(
    `SELECT decisions::text || coalesce(published::text, '') AS t FROM tournament_sheets
     WHERE decisions::text LIKE '%p:removed\\_%' OR published::text LIKE '%p:removed\\_%'`,
    [],
  );
  const n = Math.max(
    0,
    ...(taken.rows as { t: string }[]).flatMap((r) =>
      [...r.t.matchAll(/p:removed_(\d+)/g)].map((m) => Number(m[1])),
    ),
  );
  const removedKey = `p:removed_${n + 1}`;
  const key = (k: string) => (k === `p:${user}` ? removedKey : k);
  const { rows } = await c.query(
    `SELECT match_id, decisions, published FROM tournament_sheets
     WHERE decisions::text LIKE '%' || $1 || '%' OR published::text LIKE '%' || $1 || '%'`,
    [user],
  );
  for (const r of rows as {
    match_id: string;
    decisions: Record<string, unknown>;
    published: unknown;
  }[]) {
    const d = scrub(r.decisions, user) as {
      rows?: Record<string, unknown>;
      links?: Record<string, string>;
      awards?: { key: string }[];
      placed?: string[];
    };
    d.rows = Object.fromEntries(Object.entries(d.rows ?? {}).map(([k, v]) => [key(k), v]));
    d.links = Object.fromEntries(Object.entries(d.links ?? {}).filter(([, v]) => v !== user));
    d.awards = (d.awards ?? []).map((a) => ({ ...a, key: key(a.key) }));
    // A placements match's taps name the walk-in's row too.
    d.placed = (d.placed ?? []).map(key);
    // A solo side is named after its player, and the in-game name is theirs too.
    const own = r.published as {
      rows?: {
        person: { user_id: string | null; name: string } | null;
        side_name: string;
        screen_name: string | null;
      }[];
    } | null;
    for (const x of own?.rows ?? [])
      if (x.person?.user_id === user) {
        if (x.side_name === x.person.name) x.side_name = REMOVED;
        x.screen_name = null;
      }
    const p = scrub(own, user) as {
      rows?: { key: string }[];
      awards?: { key: string }[];
      order?: string[];
    } | null;
    if (p !== null) {
      p.order = (p.order ?? []).map(key);
      p.rows = (p.rows ?? []).map((x) => ({ ...x, key: key(x.key) }));
      p.awards = (p.awards ?? []).map((x) => ({ ...x, key: key(x.key) }));
    }
    await c.query(
      `UPDATE tournament_sheets SET decisions = $2, published = $3 WHERE match_id = $1`,
      [r.match_id, JSON.stringify(d), p === null ? null : JSON.stringify(p)],
    );
  }
  const versions = await c.query(
    `SELECT session_id, version, results FROM tournament_result_versions WHERE results::text LIKE '%' || $1 || '%'`,
    [user],
  );
  for (const v of versions.rows as { session_id: string; version: number; results: unknown }[])
    await c.query(
      `UPDATE tournament_result_versions SET results = $3 WHERE session_id = $1 AND version = $2`,
      [v.session_id, v.version, JSON.stringify(scrub(v.results, user))],
    );
  await c.query(
    `UPDATE tournament_result_versions SET actor_user_id = NULL, actor_name = $2 WHERE actor_user_id = $1`,
    [user, REMOVED],
  );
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
