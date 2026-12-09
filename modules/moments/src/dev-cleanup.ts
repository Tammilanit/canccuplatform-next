/**
 * The dev-only test-run cleanup (#1034; contracts/moments.md, Dev only: the test-run cleanup):
 * what moments made of one Test Cup goes. Live story runs end first, through the runner, so no
 * round is on air afterwards (a champion replay at +10/+30 min would show a deleted winner); live
 * moments end through the engine, so Screen hears their overrides end. Then their rows, their
 * history, the sources and marks that name the run, and the claim keys of its events. Only on a
 * dev server (`devTools`) and only for the tournament.
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import { KitError, ServiceForbidden, type SqlClient, isTenantId, withTenant } from "@canccu/kit";
import { claimKey } from "./cues/counters.js";
import type { AppDeps } from "./http.js";
import { lockMoment } from "./store.js";
import { endRun } from "./story/runner.js";
import { ensureStories, liveRuns } from "./story/store.js";
import type { Story } from "./story/model.js";

export interface Scope {
  tournament_id: string;
  session_ids: string[];
  match_ids: string[];
  event_ids: string[];
}

type Deps = Pick<AppDeps, "engine" | "cues">;

/** A story run is the run's when its source is one of its sessions, matches or rounds. */
const RUNS = `source = ANY($1) OR source LIKE ANY($2)`;
const runArgs = (s: Scope): [string[], string[]] => [
  [...s.session_ids.map((id) => `session:${id}`), ...s.match_ids.map((id) => `match:${id}`)],
  s.session_ids.map((id) => `round:${id}:%`),
];
/**
 * A moment is the run's when its source names a session or match (bare, as the rules write it, or
 * prefixed as a story round's `run.source` is: `match:<id>`, `session:<id>`, `round:<id>:<n>`), or
 * it is bound to a session.
 */
const MOMENTS = `source->>'ref' = ANY($1) OR source->>'ref' LIKE ANY($3) OR binding->>'ref' = ANY($2)`;
const momentArgs = (s: Scope) => [
  [...s.session_ids, ...s.match_ids, ...runArgs(s)[0]],
  s.session_ids,
  runArgs(s)[1],
];
const like = (ids: string[]) => ids.map((id) => `%${id}%`);

async function ids(c: SqlClient, sql: string, args: unknown[]): Promise<string[]> {
  return ((await c.query(sql, args)).rows as { id: string }[]).map((r) => r.id);
}

/** The rows of the run left after `runs` and `moments` are known, by table. */
async function rows(
  c: SqlClient,
  s: Scope,
  runs: string[],
  moments: string[],
  verb: "DELETE" | "COUNT",
): Promise<Record<string, number>> {
  const refs = [...s.session_ids, ...s.match_ids];
  const tables: [string, string, unknown[]][] = [
    ["moments_history", "story_run_id = ANY($1) OR moment_id = ANY($2)", [runs, moments]],
    ["moment_slots", "moment_id = ANY($1)", [moments]],
    ["moments", "id = ANY($1)", [moments]],
    ["moments_story_runs", "id = ANY($1)", [runs]],
    [
      "moments_sources",
      // The leaderboard is one event-wide row: it goes only while it is this Test Cup's.
      `(kind IN ('session', 'match') AND ref = ANY($1)) OR (kind = 'leaderboard' AND data::text LIKE $2)`,
      [refs, `%${s.tournament_id}%`],
    ],
    ["moments_story_marks", "key LIKE ANY($1)", [like(refs)]],
    ["moments_rule_retries", "dedupe_key LIKE ANY($1)", [like(refs)]],
  ];
  const out: Record<string, number> = {};
  for (const [table, where, args] of tables) {
    const sql =
      verb === "DELETE"
        ? `DELETE FROM ${table} WHERE ${where} RETURNING 1`
        : `SELECT 1 FROM ${table} WHERE ${where}`;
    const n = (await c.query(sql, args)).rows.length;
    if (n > 0) out[table] = n;
  }
  return out;
}

export async function cleanMoments(
  c: SqlClient,
  deps: Deps,
  s: Scope,
  now: Date,
): Promise<{ removed: Record<string, number>; override_ids: string[] }> {
  const doc = await ensureStories(c);
  const ctx = { c, engine: deps.engine, now, settings: doc.settings, event: doc.event };
  for (const run of await liveRuns(c, RUNS, runArgs(s), true)) {
    const story =
      doc.stories.find((x) => x.key === run.story_key) ??
      ({ name: run.story_key, finale: null } as unknown as Story);
    await endRun(ctx, run, story, "the test run was cleaned up", "cancelled");
  }
  const moments = await ids(c, `SELECT id FROM moments WHERE ${MOMENTS}`, momentArgs(s));
  for (const id of moments) {
    const m = await lockMoment(c, id);
    if (m !== null && m.ended_at === null) await deps.engine.end(c, m, "cleared", null, now);
  }
  const overrides = await ids(
    c,
    `SELECT override_id AS id FROM moment_overrides WHERE moment_id = ANY($1)`,
    [moments],
  );
  const runs = await ids(c, `SELECT id FROM moments_story_runs WHERE ${RUNS}`, runArgs(s));
  const removed = await rows(c, s, runs, moments, "DELETE");
  const claims = await deps.cues.deps.counters.forget(s.event_ids.map(claimKey));
  if (claims > 0) removed.claim_keys = claims;
  return { removed, override_ids: overrides };
}

export async function momentsResidue(
  c: SqlClient,
  deps: Deps,
  s: Scope,
): Promise<Record<string, number>> {
  const moments = await ids(c, `SELECT id FROM moments WHERE ${MOMENTS}`, momentArgs(s));
  const runs = await ids(c, `SELECT id FROM moments_story_runs WHERE ${RUNS}`, runArgs(s));
  const left = await rows(c, s, runs, moments, "COUNT");
  const claims = await deps.cues.deps.counters.held(s.event_ids.map(claimKey));
  if (claims > 0) left.claim_keys = claims;
  return left;
}

function scopeOf(request: FastifyRequest): Scope {
  if (request.service !== "tournament")
    throw new ServiceForbidden(`module ${request.service ?? "none"} may not call this`);
  const b = (request.body ?? {}) as Record<string, unknown>;
  const list = (name: string): string[] => {
    const v = b[name];
    if (!Array.isArray(v) || !v.every((x) => typeof x === "string"))
      throw new KitError(`\`${name}\` is a list of ids.`, { status: 400, code: "invalid" });
    return v;
  };
  if (typeof b.tournament_id !== "string" || b.tournament_id === "")
    throw new KitError("`tournament_id` names the Test Cup.", { status: 400, code: "invalid" });
  return {
    tournament_id: b.tournament_id,
    session_ids: list("session_ids"),
    match_ids: list("match_ids"),
    event_ids: list("event_ids"),
  };
}

export function devRoutes(app: FastifyInstance, deps: AppDeps): void {
  if (deps.devTools !== true) return;
  type Q = { Querystring: { tenant_id?: string } };
  const inTenant = async <T>(request: FastifyRequest<Q>, fn: () => Promise<T>) => {
    const tenant = request.query.tenant_id ?? "";
    if (!isTenantId(tenant)) throw new KitError("`tenant_id` names an event.", { status: 400, code: "invalid" }); // prettier-ignore
    if ((await deps.tenants.byId(tenant)) === null)
      throw new KitError("No such event.", { status: 404, code: "not_found" });
    return withTenant(tenant, fn);
  };
  app.post<Q>("/internal/moments/dev/cleanup", async (request) => {
    const s = scopeOf(request);
    return inTenant(request, async () => {
      const out = await deps.db.tenant((c) => cleanMoments(c, deps, s, deps.now()));
      await deps.outbox.flush();
      return out;
    });
  });
  app.post<Q>("/internal/moments/dev/residue", async (request) => {
    const s = scopeOf(request);
    return inTenant(request, async () => ({
      left: await deps.db.tenant((c) => momentsResidue(c, deps, s)),
    }));
  });
}
