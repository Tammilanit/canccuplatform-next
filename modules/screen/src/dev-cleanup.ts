/**
 * The dev-only test-run cleanup (#1034; contracts/screen.md, Dev only: the test-run cleanup):
 * Screen's art cache entries of the run's covers, and its copies of the run's agenda items and of
 * the overrides of the run's moments. The blurred bytes stay: they are named by their content, so
 * another cup's cover may share them, and they expire as the cache does. Only on a dev server
 * (`devTools`) and only for the tournament.
 *
 * #1084: a claim is the run's also when its override's source is one of the run's events, or is
 * about one of its sessions, matches or items (bare, or prefixed as a story's `item:<id>`), so a
 * claim whose override Moments did not name still goes. The residue also counts any claim whose
 * text names one of the run's ids, so a filter the delete lacks shows as not clean.
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import { KitError, ServiceForbidden, type TenantResolver, withTenant } from "@lanstage/kit";
import type { Db } from "./db.js";
import type { Kv } from "./kv.js";
import { coverKey, coverPath } from "./stage/art.js";

interface Scope {
  art_urls: string[];
  agenda_item_ids: string[];
  override_ids: string[];
  session_ids: string[];
  match_ids: string[];
  sim_user_ids: string[];
  event_ids: string[];
  agenda_event_ids: string[];
  tournament_id: string;
}

function scopeOf(request: FastifyRequest): Scope {
  if (request.service !== "tournament")
    throw new ServiceForbidden(`module ${request.service ?? "none"} may not call this`);
  const b = (request.body ?? {}) as Record<string, unknown>;
  const list = (name: keyof Scope): string[] => {
    const v = b[name];
    if (!Array.isArray(v) || !v.every((x) => typeof x === "string"))
      throw new KitError(`\`${name}\` is a list.`, { status: 400, code: "invalid" });
    return v;
  };
  if (typeof b.tournament_id !== "string" || b.tournament_id === "")
    throw new KitError("`tournament_id` names the Test Cup.", { status: 400, code: "invalid" });
  return {
    art_urls: list("art_urls"),
    agenda_item_ids: list("agenda_item_ids"),
    override_ids: list("override_ids"),
    session_ids: list("session_ids"),
    match_ids: list("match_ids"),
    sim_user_ids: list("sim_user_ids"),
    event_ids: list("event_ids"),
    agenda_event_ids: list("agenda_event_ids"),
    tournament_id: b.tournament_id,
  };
}

const like = (ids: string[]) => ids.filter((id) => id !== "").map((id) => `%${id}%`);
const refs = (s: Scope) => [
  ...s.session_ids,
  ...s.match_ids,
  ...s.agenda_item_ids,
  ...s.session_ids.map((id) => `session:${id}`),
  ...s.match_ids.map((id) => `match:${id}`),
  ...s.agenda_item_ids.map((id) => `item:${id}`),
];
const CLAIMS = `override_id = ANY($1) OR override->'source'->>'event_id' = ANY($2)
  OR override->'source'->>'ref' = ANY($3) OR override->'source'->>'ref' LIKE ANY($4)`;

const ROWS: [table: string, where: string, args: (s: Scope) => unknown[], second?: string][] = [
  ["screen_agenda_items", "id = ANY($1)", (s) => [s.agenda_item_ids]],
  [
    "screen_claims",
    CLAIMS,
    (s) => [
      s.override_ids,
      [...s.event_ids, ...s.agenda_event_ids],
      refs(s),
      s.session_ids.map((id) => `round:${id}:%`),
    ],
    "override::text LIKE ANY($5)",
  ],
];

async function each(
  deps: { db: Db; kv: Kv },
  s: Scope,
  drop: boolean,
): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  // The cache keys the path a guest reads, as `ArtCache.of` does.
  const covers = s.art_urls
    .map(coverPath)
    .filter((p): p is string => p !== null)
    .map(coverKey);
  let held = 0;
  for (const key of covers) if ((await deps.kv.get(key)) !== null) held += 1;
  if (drop && covers.length > 0) await deps.kv.del(...covers);
  if (held > 0) out.art_covers = held;
  await deps.db.tenant(async (c) => {
    // The residue's second path: any id of the run the row's text names.
    const named = like([s.tournament_id, ...s.session_ids, ...s.match_ids, ...s.agenda_item_ids, ...s.sim_user_ids]); // prettier-ignore
    for (const [table, where, args, second] of ROWS) {
      const sql = drop
        ? `DELETE FROM ${table} WHERE ${where} RETURNING 1`
        : second === undefined
          ? `SELECT 1 FROM ${table} WHERE ${where}`
          : `SELECT 1 FROM ${table} WHERE (${where}) OR (${second})`;
      const values = !drop && second !== undefined ? [...args(s), named] : args(s);
      const n = (await c.query(sql, values)).rows.length;
      if (n > 0) out[table] = n;
    }
  });
  return out;
}

export function devRoutes(
  app: FastifyInstance,
  deps: { db: Db; kv: Kv; tenants: TenantResolver; devTools?: boolean | undefined },
): void {
  if (deps.devTools !== true) return;
  type Q = { Querystring: { tenant_id?: string } };
  const inTenant = async <T>(request: FastifyRequest<Q>, fn: () => Promise<T>) => {
    const id = request.query.tenant_id ?? "";
    const ctx = id === "" ? null : await deps.tenants.byId(id);
    if (ctx === null) throw new KitError("No such event.", { status: 404, code: "not_found" });
    return withTenant(ctx.tenant_id, fn);
  };
  app.post<Q>("/internal/screen/dev/cleanup", async (request) => {
    const s = scopeOf(request);
    return inTenant(request, async () => ({ removed: await each(deps, s, true) }));
  });
  app.post<Q>("/internal/screen/dev/residue", async (request) => {
    const s = scopeOf(request);
    return inTenant(request, async () => ({ left: await each(deps, s, false) }));
  });
}
