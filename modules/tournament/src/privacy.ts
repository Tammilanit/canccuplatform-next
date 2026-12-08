/**
 * The hub's privacy page (contracts/README.md, Privacy; D16): the export (privacy-export.ts) and the
 * deletion of everything the tournament holds on the caller at this event. Sign-ups to sessions not yet locked go (and the
 * runs' entrants with them); a locked or finished session keeps the caller's place, points and
 * finalist row as "Removed player", so counts, points and totals stay.
 */
import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import type { SqlClient } from "@canccu/kit";
import { signedIn, tenantOf } from "./http.js";
import type { AppDeps } from "./http.js";
import { mine } from "./privacy-export.js";
import { lockedNow, syncEntrants } from "./sessions.js";
import { onSession } from "./store.js";
import type { SessionRow } from "./types.js";
import { forgetPresence } from "./where-to-go.js";

const REMOVED = "Removed player";

/**
 * The same JSON with every person of `user` as the removed one, ids gone (the run, results).
 * `entrants` are the user's entrant ids in the run: a solo side (a run's match side or placement)
 * names its player but carries only entrant ids.
 */
function scrub(value: unknown, user: string, entrants: string[] = []): unknown {
  if (Array.isArray(value))
    return value.map((x) => scrub(x, user, entrants)).filter((x) => x !== user);
  if (typeof value !== "object" || value === null) return value;
  const o = value as Record<string, unknown>;
  if (o.user_id === user) return { ...o, user_id: null, discord_user_id: null, name: REMOVED };
  const out = Object.fromEntries(Object.entries(o).map(([k, v]) => [k, scrub(v, user, entrants)]));
  // A Result's own name is its side's: a solo player's is theirs.
  const solo =
    o.team_id === null &&
    ((Array.isArray(o.people) &&
      (o.people as { user_id?: unknown }[]).some((p) => p.user_id === user)) ||
      (Array.isArray(o.entrant_ids) && o.entrant_ids.some((e) => entrants.includes(e as string))));
  if (solo && "name" in o) out.name = REMOVED;
  return out;
}

const entrantsOf = (run: unknown, user: string): string[] =>
  ((run as { entrants?: { id: string; user_id: string | null }[] } | null)?.entrants ?? [])
    .filter((e) => e.user_id === user)
    .map((e) => e.id);

/** Where the person's names and Discord ids are kept: table, user id column, value column. */
const KNOWN_AS: [string, string, string][] = [
  ...["registrations", "points", "finalists", "interests", "join_requests"].flatMap(
    (t): [string, string, string][] => [
      [`tournament_${t}`, "user_id", "name"],
      [`tournament_${t}`, "user_id", "discord_user_id"],
    ],
  ),
  ["tournament_history", "actor_user_id", "actor_name"],
  ["tournament_result_versions", "actor_user_id", "actor_name"],
  ["tournament_screens", "uploaded_by_user_id", "uploaded_by_name"],
  ["tournament_reader", "set_by_user_id", "set_by_name"],
];

/** The person's names and Discord ids, read before the delete clears them. */
async function knownAs(c: SqlClient, user: string): Promise<string[]> {
  const { rows } = await c.query(
    KNOWN_AS.map(([t, id, v]) => `SELECT ${v} AS v FROM ${t} WHERE ${id} = $1`).join(" UNION "),
    [user],
  );
  return (rows as { v: unknown }[])
    .map((r) => r.v)
    .filter((v): v is string => typeof v === "string" && v !== "" && v !== REMOVED);
}

/** The JSON with each of the person's names, ids and keys (`p:<user id>`) taken out. */
function unname(value: unknown, user: string, known: string[]): unknown {
  if (typeof value === "string")
    return value === user || known.includes(value) ? REMOVED : value.replaceAll(user, "removed");
  if (Array.isArray(value)) return value.map((x) => unname(x, user, known));
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(
    Object.entries(value).map(([k, v]) => [unname(k, user, known), unname(v, user, known)]),
  );
}

/**
 * A write's answer is kept 24 hours for its retry (idempotency.ts). The person's own keys go; an
 * answer another caller was given keeps its key, so their retry still answers, without the person.
 */
async function forgetKeys(c: SqlClient, user: string, known: string[]): Promise<void> {
  await c.query(`DELETE FROM tournament_idempotency WHERE caller = $1`, [`user:${user}`]);
  const { rows } = await c.query(
    `SELECT caller, key, body FROM tournament_idempotency
     WHERE EXISTS (SELECT 1 FROM unnest($1::text[]) n WHERE strpos(body::text, n) > 0)`,
    [[user, ...known]],
  );
  for (const r of rows as { caller: string; key: string; body: unknown }[])
    await c.query(`UPDATE tournament_idempotency SET body = $3 WHERE caller = $1 AND key = $2`, [
      r.caller,
      r.key,
      JSON.stringify(unname(scrub(r.body, user), user, known)),
    ]);
}

async function forget(deps: AppDeps, c: SqlClient, tenant: string, user: string): Promise<void> {
  const known = await knownAs(c, user);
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
      // The loaded run still lists a sign-up that syncEntrants just took out of the newer one.
      const ids = [...new Set([...entrantsOf(s.run, user), ...entrantsOf(run, user)])];
      await w.c.query(
        `UPDATE tournament_sessions SET run = $2, results = $3, reveal = $4 WHERE id = $1`,
        [
          s.id,
          run === null ? null : JSON.stringify(scrub(run, user, ids)),
          s.results === null ? null : JSON.stringify(scrub(s.results, user, ids)),
          s.reveal === null ? null : JSON.stringify(scrub(s.reveal, user, ids)),
        ],
      );
      for (const m of w.l.matches.filter((x) => x.results !== null))
        await w.c.query(`UPDATE tournament_matches SET results = $2 WHERE id = $1`, [
          m.id,
          JSON.stringify(scrub(m.results, user, ids)),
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
  await forgetKeys(c, user, known);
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
