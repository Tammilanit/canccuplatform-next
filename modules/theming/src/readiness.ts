/**
 * `GET /internal/theming/readiness` (contracts/theming.md, For admin; #1599): what admin's
 * "Before the doors open" asks of the theme. A published revision; without one the screens and
 * the hub show the platform defaults, which nobody chose for the event.
 */
import type { FastifyInstance } from "fastify";
import { isTenantId, onlyAdminReadiness, readinessBody, withTenant } from "@lanstage/kit";
import type { TenantResolver } from "@lanstage/kit";
import type { Db } from "./db.js";
import { WRITE, invalidRequest, notFound } from "./http.js";
import { currentRevision } from "./publish.js";

export function readinessRoutes(
  app: FastifyInstance,
  deps: { db: Db; tenants: TenantResolver },
): void {
  app.get<{ Querystring: { tenant_id?: string } }>(
    "/internal/theming/readiness",
    async (request) => {
      onlyAdminReadiness(request.service);
      const tenant = request.query.tenant_id;
      if (tenant === undefined || !isTenantId(tenant))
        throw invalidRequest("A tenant_id is required.");
      if ((await deps.tenants.byId(tenant)) === null) throw notFound();
      const revision = await withTenant(tenant, () => deps.db.tenant((c) => currentRevision(c)));
      return readinessBody([
        {
          id: "theming.published",
          name: "theme",
          severity: "minor",
          ready: revision > 0,
          text: "No theme is published",
          why: "The screens and the hub show the platform's plain look.",
          read_right: WRITE,
          fix: { href: "/theming/studio/", label: "Publish a theme", right: WRITE },
        },
      ]);
    },
  );
}
