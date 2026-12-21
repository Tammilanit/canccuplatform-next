/**
 * Food's status for admin's control center (contracts/pizza.md, Status; #744): the open orders and
 * the next close, for the Food tile. A module call by the service name, outside the event's
 * hostname: the event in `tenant_id`, the kit's service identity, and admin alone.
 */
import type { FastifyInstance } from "fastify";
import { KitError, ServiceForbidden, withTenant } from "@lanstage/kit";
import { installServiceIdentity } from "@lanstage/kit/fastify";
import type { AppDeps } from "./http.js";

type Query = { Querystring: { tenant_id?: string } };

export function statusRoutes(app: FastifyInstance, deps: AppDeps): void {
  void app.register((scope, _opts, done) => {
    installServiceIdentity(scope, deps.service, { prefix: "/internal/pizza/" });
    scope.get<Query>("/internal/pizza/status", async (request) => {
      if (request.service !== "admin")
        throw new ServiceForbidden(`module ${request.service ?? "none"} may not call this`);
      const id = request.query.tenant_id ?? "";
      const ctx = id === "" ? null : await deps.tenants.byId(id);
      if (ctx === null) throw new KitError("No such event.", { status: 404, code: "not_found" });
      return withTenant(ctx.tenant_id, () =>
        deps.db.tenant(async (c) => {
          const { rows } = await c.query(
            `SELECT count(*)::int AS open, min(closes_at) AS next
             FROM pizza_orders WHERE state = 'open'`,
            [],
          );
          const next = rows[0]?.next as Date | null | undefined;
          return {
            open_orders: Number(rows[0]?.open ?? 0),
            next_close_at: next?.toISOString() ?? null,
          };
        }),
      );
    });
    done();
  });
}
