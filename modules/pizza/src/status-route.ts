/**
 * Food's status for admin's control center (contracts/pizza.md, Status; #744): the open orders and
 * the next close, for the Food tile, and the orders closed but not called in yet, which admin lists
 * under "Needs you". A module call by the service name, outside the event's hostname: the event in
 * `tenant_id`, the kit's service identity, and admin alone.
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
          const waiting = await c.query(
            `SELECT id, seq, pizzeria_name, holder_name, closed_at FROM pizza_orders
             WHERE state = 'closed' ORDER BY closed_at, id`,
            [],
          );
          const next = rows[0]?.next as Date | null | undefined;
          return {
            open_orders: Number(rows[0]?.open ?? 0),
            next_close_at: next?.toISOString() ?? null,
            not_called_in: waiting.rows.map((o) => ({
              id: o.id as string,
              seq: Number(o.seq),
              pizzeria_name: o.pizzeria_name as string,
              holder_name: (o.holder_name as string | null) ?? null,
              closed_at: (o.closed_at as Date | null)?.toISOString() ?? null,
            })),
          };
        }),
      );
    });
    done();
  });
}
