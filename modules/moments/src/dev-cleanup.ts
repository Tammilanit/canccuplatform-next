/**
 * The dev-only test-run cleanup (#1034; contracts/moments.md, Dev only: the test-run cleanup):
 * what moments made of one Test Cup goes. Live story runs end first, through the runner, so no
 * round is on air afterwards (a champion replay at +10/+30 min would show a deleted winner); live
 * moments end through the engine, so Screen hears their overrides end. Then their rows, their
 * history, the sources and marks that name the run, and the claim keys of its events. Only on a
 * dev server (`devTools`) and only for the tournament.
 *
 * #1084: rows that carry no session or match id are the run's too: stories of its agenda items
 * (`item:<id>`) with every round of theirs, moments of its events (the standings rule's), and the
 * event-wide leaderboard while it is the Test Cup's (`leaderboard_source`, so the tournament sends
 * its default cup's again). The residue also counts by a second path, any row whose text names one
 * of the run's ids, so a filter the delete lacks shows as not clean.
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import { KitError, ServiceForbidden, type SqlClient, isTenantId, withTenant } from "@lanstage/kit";
import { claimKey } from "./cues/counters.js";
import type { AppDeps } from "./http.js";
import { lockMoment } from "./store.js";
import { endRun } from "./story/runner.js";
import { ensureStories, holdStories, liveRuns, markCleaned } from "./story/store.js";
import type { Story } from "./story/model.js";

export interface Scope {
  tournament_id: string;
  session_ids: string[];
  match_ids: string[];
  event_ids: string[];
  agenda_event_ids: string[];
  agenda_item_ids: string[];
  sim_user_ids: string[];
}

type Deps = Pick<AppDeps, "engine" | "cues">;

/** A story run is the run's when its source is one of its sessions, matches, rounds or items. */
const RUNS = `source = ANY($1) OR source LIKE ANY($2)`;
const runArgs = (s: Scope): [string[], string[]] => [
  [
    ...s.session_ids.map((id) => `session:${id}`),
    ...s.match_ids.map((id) => `match:${id}`),
    ...s.agenda_item_ids.map((id) => `item:${id}`),
  ],
  s.session_ids.map((id) => `round:${id}:%`),
];
/**
 * A moment is the run's when its source names a session, match or item (bare, as the rules write
 * it, or prefixed as a story round's `run.source` is: `match:<id>`, `session:<id>`,
 * `round:<id>:<n>`, `item:<id>`), it is bound to a session, a rule made it of one of the run's
 * events, or it is a round of one of the run's stories (`story:<run id>:…`, round.ts).
 */
const MOMENTS = `source->>'ref' = ANY($1) OR source->>'ref' LIKE ANY($3) OR binding->>'ref' = ANY($2)
  OR source->>'event_id' = ANY($4) OR dedupe_key LIKE ANY($5)`;
const momentArgs = (s: Scope, runs: string[]) => [
  [...s.session_ids, ...s.match_ids, ...runArgs(s)[0]],
  s.session_ids,
  runArgs(s)[1],
  [...s.event_ids, ...s.agenda_event_ids],
  runs.map((id) => `story:${id}:%`),
];
const like = (ids: string[]) => ids.filter((id) => id !== "").map((id) => `%${id}%`);
/**
 * The event-wide leaderboard while it is the Test Cup's: by the tournament it names, or, kept
 * before it named one, by the simulated people in it.
 */
const BOARD = `kind = 'leaderboard' AND (data->>'tournament_id' = $1
  OR (data->>'tournament_id' IS NULL AND data::text LIKE ANY($2)))`;
/** Every id of the run a row's text may name: the residue's second path. */
const named = (s: Scope) =>
  like([s.tournament_id, ...s.session_ids, ...s.match_ids, ...s.agenda_item_ids, ...s.sim_user_ids]); // prettier-ignore

/**
 * The run's items leave moments' copy of the agenda now (#1168): agenda drops them only after
 * this, and its `agenda.item.removed` comes back through the stream later still, so meanwhile the
 * tick fired an item's story again, its first run deleted here. Their ids stay in `dropped` until
 * an agenda without them is stored, since a read of the same agenda version may come first
 * (#1191); `revision` stays, or agenda's real next version would be refused. Answers how many went.
 */
async function dropItems(c: SqlClient, s: Scope): Promise<number> {
  const { rows } = await c.query(
    `SELECT data->'items' AS items, data->'dropped' AS dropped FROM moments_sources
     WHERE kind = 'agenda' AND ref = '' FOR UPDATE`,
  );
  const row = rows[0] as { items?: unknown; dropped?: unknown } | undefined;
  const items = row?.items;
  if (!Array.isArray(items)) return 0;
  const gone = items
    .map((i: { id?: unknown } | null) => String(i?.id))
    .filter((id) => s.agenda_item_ids.includes(id));
  if (gone.length > 0) {
    const was = Array.isArray(row?.dropped) ? (row.dropped as string[]) : [];
    const kept = items.filter((i: { id?: unknown } | null) => !gone.includes(String(i?.id)));
    await c.query(
      `UPDATE moments_sources SET data = data || jsonb_build_object('items', $1::jsonb, 'dropped', $2::jsonb)
       WHERE kind = 'agenda' AND ref = ''`,
      [JSON.stringify(kept), JSON.stringify([...new Set([...was, ...gone])])],
    );
  }
  return gone.length;
}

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
  // [name, table, where, its values, the residue's second path on the next placeholder]
  const tables: [string, string, string, unknown[], string?][] = [
    ["moments_history", "moments_history", "story_run_id = ANY($1) OR moment_id = ANY($2)", [runs, moments]], // prettier-ignore
    ["moment_slots", "moment_slots", "moment_id = ANY($1)", [moments]],
    ["moments", "moments", "id = ANY($1)", [moments], "(source::text || content::text || coalesce(dedupe_key, '')) LIKE ANY($2)"], // prettier-ignore
    ["moments_story_runs", "moments_story_runs", "id = ANY($1)", [runs], "(source || facts::text) LIKE ANY($2)"], // prettier-ignore
    ["moments_sources", "moments_sources", "kind IN ('session', 'match') AND ref = ANY($1)", [refs], "kind <> 'leaderboard' AND (data - 'dropped')::text LIKE ANY($2)"], // prettier-ignore
    ["leaderboard_source", "moments_sources", BOARD, [s.tournament_id, like(s.sim_user_ids)], "kind = 'leaderboard' AND data::text LIKE ANY($3)"], // prettier-ignore
    ["moments_story_marks", "moments_story_marks", "key LIKE ANY($1)", [like(refs)]],
    ["moments_rule_retries", "moments_rule_retries", "dedupe_key LIKE ANY($1)", [like(refs)]],
  ];
  const out: Record<string, number> = {};
  for (const [name, table, where, args, second] of tables) {
    const sql =
      verb === "DELETE"
        ? `DELETE FROM ${table} WHERE ${where} RETURNING 1`
        : second === undefined
          ? `SELECT 1 FROM ${table} WHERE ${where}`
          : `SELECT 1 FROM ${table} WHERE (${where}) OR (${second})`;
    const values = verb === "COUNT" && second !== undefined ? [...args, named(s)] : args;
    const n = (await c.query(sql, values)).rows.length;
    if (n > 0) out[name] = n;
  }
  return out;
}

export async function cleanMoments(
  c: SqlClient,
  deps: Deps,
  s: Scope,
  now: Date,
): Promise<{ removed: Record<string, number>; override_ids: string[] }> {
  await holdStories(c);
  const items = await dropItems(c, s);
  const doc = await ensureStories(c);
  const ctx = { c, engine: deps.engine, now, settings: doc.settings, event: doc.event };
  for (const run of await liveRuns(c, RUNS, runArgs(s), true)) {
    const story =
      doc.stories.find((x) => x.key === run.story_key) ??
      ({ name: run.story_key, finale: null } as unknown as Story);
    await endRun(ctx, run, story, "the test run was cleaned up", "cancelled");
  }
  const runs = await ids(c, `SELECT id FROM moments_story_runs WHERE ${RUNS}`, runArgs(s));
  const moments = await ids(c, `SELECT id FROM moments WHERE ${MOMENTS}`, momentArgs(s, runs));
  for (const id of moments) {
    const m = await lockMoment(c, id);
    if (m !== null && m.ended_at === null) await deps.engine.end(c, m, "cleared", null, now);
  }
  const overrides = await ids(
    c,
    `SELECT override_id AS id FROM moment_overrides WHERE moment_id = ANY($1)`,
    [moments],
  );
  const removed = await rows(c, s, runs, moments, "DELETE");
  await markCleaned(c, runArgs(s)[0], s.session_ids);
  if (items > 0) removed.agenda_items = items;
  const claims = await deps.cues.deps.counters.forget(s.event_ids.map(claimKey));
  if (claims > 0) removed.claim_keys = claims;
  return { removed, override_ids: overrides };
}

export async function momentsResidue(
  c: SqlClient,
  deps: Deps,
  s: Scope,
): Promise<Record<string, number>> {
  const runs = await ids(c, `SELECT id FROM moments_story_runs WHERE ${RUNS}`, runArgs(s));
  const moments = await ids(c, `SELECT id FROM moments WHERE ${MOMENTS}`, momentArgs(s, runs));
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
    agenda_event_ids: list("agenda_event_ids"),
    agenda_item_ids: list("agenda_item_ids"),
    sim_user_ids: list("sim_user_ids"),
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
