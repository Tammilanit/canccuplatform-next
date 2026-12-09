/**
 * The dev-only test-run cleanup (#1034; contracts/screen.md, Dev only: the test-run cleanup):
 * Screen's art cache entries of the run's covers, and its copies of the run's agenda items and of
 * the overrides of the run's moments. The blurred bytes stay: they are named by their content, so
 * another cup's cover may share them, and they expire as the cache does. Only on a dev server
 * (`devTools`) and only for the tournament.
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import { KitError, ServiceForbidden, type TenantResolver, withTenant } from "@canccu/kit";
import type { Db } from "./db.js";
import type { Kv } from "./kv.js";
import { coverKey, coverPath } from "./stage/art.js";

interface Scope {
  art_urls: string[];
  agenda_item_ids: string[];
  override_ids: string[];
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
  return {
    art_urls: list("art_urls"),
    agenda_item_ids: list("agenda_item_ids"),
    override_ids: list("override_ids"),
  };
}

const ROWS: [table: string, where: string, pick: (s: Scope) => string[]][] = [
  ["screen_agenda_items", "id = ANY($1)", (s) => s.agenda_item_ids],
  ["screen_claims", "override_id = ANY($1)", (s) => s.override_ids],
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
    for (const [table, where, pick] of ROWS) {
      const sql = drop
        ? `DELETE FROM ${table} WHERE ${where} RETURNING 1`
        : `SELECT 1 FROM ${table} WHERE ${where}`;
      const n = (await c.query(sql, [pick(s)])).rows.length;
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
