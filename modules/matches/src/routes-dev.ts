/**
 * The dev-only test-run cleanup (#1034; contracts/matches.md, Dev only: the test-run cleanup):
 * the tournament asks matches to drop a Test Cup's runs, with everything under them (done runs
 * would skew later balanced teams), their unsent events and the simulated people's keys. Only on
 * a dev server (`devTools`) and only for the tournament, the runs' owner.
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import { ServiceForbidden, type SqlClient } from "@lanstage/kit";
import { invalid } from "./errors.js";
import { inTenant } from "./http.js";
import type { AppDeps } from "./http.js";

interface Scope {
  session_ids: string[];
  run_ids: string[];
  sim_user_ids: string[];
}

function scopeOf(request: FastifyRequest): Scope {
  if (request.service !== "tournament")
    throw new ServiceForbidden(`module ${request.service ?? "none"} may not call this`);
  const b = (request.body ?? {}) as Record<string, unknown>;
  const list = (name: keyof Scope): string[] => {
    const v = b[name];
    if (!Array.isArray(v) || !v.every((x) => typeof x === "string"))
      throw invalid(name, "must be a list of strings");
    return v;
  };
  return { session_ids: list("session_ids"), run_ids: list("run_ids"), sim_user_ids: list("sim_user_ids") }; // prettier-ignore
}

/** Each kind of row of the run, as one `WHERE` over the scope's three lists. */
const ROWS: [table: string, where: string][] = [
  // The run's rows cascade from it (entrants, teams, rounds, matches, games, screenshots, rooms…).
  ["matches_runs", "owner_module = 'tournament' AND (owner_id = ANY($1) OR id = ANY($2))"],
  // An unsent event names its run; sending it later would tell of a run that is gone.
  ["matches_outbox", "event LIKE ANY(SELECT '%' || r || '%' FROM unnest($2::text[]) r)"],
  [
    "matches_idempotency",
    `caller = ANY(SELECT 'user:' || u FROM unnest($3::text[]) u)
     OR key LIKE ANY(SELECT '%' || i || '%' FROM unnest($1::text[] || $2::text[]) i)`,
  ],
];

async function each(
  c: SqlClient,
  scope: Scope,
  sql: (table: string, where: string) => string,
): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  for (const [table, where] of ROWS) {
    // Every statement names all three lists, so Postgres types each one it is sent.
    const typed = `(${where}) AND $1::text[] IS NOT NULL AND $2::text[] IS NOT NULL AND $3::text[] IS NOT NULL`;
    const { rows } = await c.query(sql(table, typed), [
      scope.session_ids,
      scope.run_ids,
      scope.sim_user_ids,
    ]);
    const n = Number((rows[0] as { n?: unknown } | undefined)?.n ?? rows.length);
    if (n > 0) out[table] = n;
  }
  return out;
}

export function devRoutes(app: FastifyInstance, deps: AppDeps): void {
  if (deps.devTools !== true) return;
  type Q = { Querystring: { tenant_id?: string } };
  app.post<Q>("/internal/matches/dev/cleanup", async (request) => {
    const scope = scopeOf(request);
    return inTenant(deps, request, async () => ({
      removed: await deps.db.tenant((c) =>
        each(c, scope, (t, where) => `DELETE FROM ${t} WHERE ${where} RETURNING 1`),
      ),
    }));
  });
  app.post<Q>("/internal/matches/dev/residue", async (request) => {
    const scope = scopeOf(request);
    return inTenant(deps, request, async () => ({
      left: await deps.db.tenant((c) =>
        each(c, scope, (t, where) => `SELECT count(*)::int AS n FROM ${t} WHERE ${where}`),
      ),
    }));
  });
}
