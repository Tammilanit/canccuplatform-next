/**
 * The tournament's status for admin's control center (contracts/tournament.md, Status; #744): the
 * sessions running now and the next one's start, for the Tournament tile. A module call by the
 * service name: the event in `tenant_id`, the kit's service identity, and admin alone.
 */
import type { FastifyInstance } from "fastify";
import { ServiceForbidden, withTenant } from "@lanstage/kit";
import { installServiceIdentity } from "@lanstage/kit/fastify";
import type { AppDeps } from "./http.js";

type Query = { Querystring: { tenant_id?: string } };

export function adminStatusRoutes(app: FastifyInstance, deps: AppDeps): void {
  void app.register((scope, _opts, done) => {
    installServiceIdentity(scope, deps.service, { prefix: "/internal/tournament/" });
    scope.get<Query>("/internal/tournament/status", async (request, reply) => {
      if (request.service !== "admin")
        throw new ServiceForbidden(`module ${request.service ?? "none"} may not call this`);
      const id = request.query.tenant_id ?? "";
      const ctx = id === "" ? null : await deps.tenants.byId(id);
      if (ctx === null)
        return reply.code(404).send({ error: { code: "not_found", message: "No such event." } });
      return withTenant(ctx.tenant_id, () =>
        deps.db.tenant(async (c) => {
          const { rows } = await c.query(
            `SELECT count(*) FILTER (WHERE status = 'running')::int AS running,
                    min(starts_at) FILTER (WHERE status IN
                      ('scheduled', 'registration_open', 'registration_closed')
                      AND starts_at > $1) AS next
             FROM tournament_sessions`,
            [deps.now()],
          );
          const next = rows[0]?.next as Date | null | undefined;
          return {
            sessions_running: Number(rows[0]?.running ?? 0),
            next_session_at: next?.toISOString() ?? null,
          };
        }),
      );
    });
    done();
  });
}
