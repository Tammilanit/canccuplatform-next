/**
 * The hub's privacy page (contracts/README.md, Privacy; D16): the export (privacy-export.ts) and the
 * deletion of everything the tournament holds on the caller at this event. Sign-ups to sessions not yet locked go (and the
 * runs' entrants with them); a locked or finished session keeps the caller's place, points and
 * finalist row as "Removed player", so counts, points and totals stay.
 *
 * The delete walks the registry of every place a person appears (privacy-places.ts), in its
 * order: a plain column is one statement per table, the rest is a walker's (privacy-walkers.ts).
 */
import type { FastifyInstance } from "fastify";
import type { SqlClient } from "@lanstage/kit";
import { signedIn, tenantOf } from "./http.js";
import type { AppDeps } from "./http.js";
import { mine } from "./privacy-export.js";
import { REMOVED, freshRuns, gameNamesOf, placeholdersOf } from "./privacy-names.js";
import { PLACES } from "./privacy-places.js";
import type { Place } from "./privacy-places.js";
import { WALKERS, answerNamesOf, lockSessions } from "./privacy-walkers.js";
import type { Forget } from "./privacy-walkers.js";
import type { RunView } from "./types.js";

/** The statement that scrubs `p`, with the others of its table that share it; null for a walker's. */
function statementOf(p: Place): { id: string; sql: string; prefix: string } | null {
  const s = p.scrub;
  if (s.kind === "walk") return null;
  if (s.kind === "delete")
    return {
      id: `delete ${p.table} ${s.who}`,
      sql: `DELETE FROM ${p.table} WHERE ${s.who} = $1`,
      prefix: s.prefix ?? "",
    };
  if (s.kind === "set") {
    // One statement sets every column of the table found by the same `who`: setting `who` itself
    // first would lose the rows for the rest.
    const sets = PLACES.flatMap((q) =>
      q.table === p.table && q.scrub.kind === "set" && q.scrub.who === s.who
        ? [`${q.column} = ${valueOf(q.column, q.scrub.to, q.scrub.when)}`]
        : [],
    );
    return {
      id: `set ${p.table} ${s.who}`,
      sql: `UPDATE ${p.table} SET ${sets.join(", ")} WHERE ${s.who} = $1`,
      prefix: "",
    };
  }
  // A JSON array (the column's, or one field's) without the person's elements, in its order.
  const at = s.path.path === "" ? p.column : `${p.column}->'${s.path.path}'`;
  const byId = s.path.as === "has_user_id";
  const keep = byId ? `e->>'user_id' IS DISTINCT FROM $1` : `e <> to_jsonb($1::text)`;
  const has = byId
    ? `${at} @> jsonb_build_array(jsonb_build_object('user_id', $1::text))`
    : `${at} ? $1`;
  const kept = `(SELECT COALESCE(jsonb_agg(e ORDER BY i), '[]'::jsonb) FROM jsonb_array_elements(${at}) WITH ORDINALITY AS x(e, i) WHERE ${keep})`; // prettier-ignore
  const to = s.path.path === "" ? kept : `jsonb_set(${p.column}, '{${s.path.path}}', ${kept})`;
  return {
    id: `drop ${p.table} ${p.column}`,
    sql: `UPDATE ${p.table} SET ${p.column} = ${to} WHERE jsonb_typeof(${at}) = 'array' AND ${has}`, // prettier-ignore
    prefix: "",
  };
}

const valueOf = (column: string, to: "null" | "removed", when?: string) => {
  const value = to === "null" ? "NULL" : "$2";
  return when === undefined ? value : `CASE WHEN ${when} THEN ${value} ELSE ${column} END`;
};

async function forget(
  deps: AppDeps,
  c: SqlClient,
  tenant: string,
  user: string,
  fresh: ReadonlyMap<string, RunView>,
): Promise<void> {
  await lockSessions(c);
  // Read before any place is scrubbed: the sheets' links and the game's names tie them to the person.
  const names = await gameNamesOf(c, user, fresh);
  const removed = await placeholdersOf(c, names, await answerNamesOf(c, user));
  const f: Forget = { deps, c, tenant, names, whom: { user, entrants: [], names: names.all, removed } }; // prettier-ignore
  const done = new Set<string>();
  for (const p of PLACES) {
    const st = statementOf(p);
    const id = st?.id ?? (p.scrub.kind === "walk" ? `walk ${p.scrub.walker}` : "");
    if (done.has(id)) continue;
    done.add(id);
    if (st !== null) {
      const params = st.sql.includes("$2") ? [st.prefix + user, REMOVED] : [st.prefix + user];
      await c.query(st.sql, params);
    } else if (p.scrub.kind === "walk") await WALKERS[p.scrub.walker](f);
  }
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
    const fresh = await freshRuns(deps, tenant);
    await deps.db.tenant((c) => forget(deps, c, tenant, session.userId, fresh));
    await deps.outbox.flush();
    return reply.status(204).send();
  });
}
