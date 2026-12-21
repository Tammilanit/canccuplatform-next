/**
 * Moments' status for admin's control center (contracts/moments.md, Status; #744): the moments on
 * air now and the next scheduled announcement, for the Moments tile. Admin alone may ask.
 */
import type { FastifyInstance } from "fastify";
import { KitError, ServiceForbidden, isTenantId, withTenant } from "@lanstage/kit";
import type { AppDeps } from "./http.js";

export function adminStatusRoutes(app: FastifyInstance, deps: AppDeps): void {
  app.get<{ Querystring: { tenant_id?: string } }>("/internal/moments/status", async (request) => {
    if (request.service !== "admin")
      throw new ServiceForbidden(`module ${request.service ?? "none"} may not call this`);
    const tenant = request.query.tenant_id ?? "";
    const ctx = isTenantId(tenant) ? await deps.tenants.byId(tenant) : null;
    if (ctx === null) throw new KitError("No such event.", { status: 404, code: "not_found" });
    return withTenant(tenant, () =>
      deps.db.tenant(async (c) => {
        const { rows } = await c.query(
          `SELECT
             (SELECT count(*)::int FROM moments
               WHERE ended_at IS NULL AND (expires_at IS NULL OR expires_at > $1)) AS on_air,
             (SELECT min(fire_at) FROM moments_announcements
               WHERE status = 'scheduled') AS next`,
          [deps.now()],
        );
        const next = rows[0]?.next as Date | null | undefined;
        return {
          on_air: Number(rows[0]?.on_air ?? 0),
          next_announcement_at: next?.toISOString() ?? null,
        };
      }),
    );
  });
}
