/** The matches module's Fastify app: health, the crew's API on an event's hostname, the owner's internal API. */
import Fastify from "fastify";
import { isTenantId } from "@lanstage/kit";
import type { FastifyInstance } from "fastify";
import { install, installServiceIdentity, installTenancy } from "@lanstage/kit/fastify";
import { noteTenant } from "./db.js";
import type { AppDeps } from "./http.js";
import { privacyRoutes } from "./privacy.js";
import { devRoutes } from "./routes-dev.js";
import { internalRoutes } from "./routes-internal.js";
import { resultRoutes } from "./routes-results.js";
import { runRoutes } from "./routes-runs.js";
import { teamRoutes } from "./routes-teams.js";

export function buildApp(deps: AppDeps): FastifyInstance {
  // One trusted hop, Caddy: request.ip is the address Caddy appended, never one a client sent.
  const app = Fastify({ logger: false, trustProxy: (_address: string, hop: number) => hop === 0 });
  install(app, { health: deps.health });
  // Internal paths name their tenant in `tenant_id`: the Host is the module's own, never an event's.
  // The hourly upkeep reaches an event from its first request on, crew's or owner's.
  const noted = new Set<string>();
  const note = async (id: string | undefined) => {
    if (id === undefined || noted.has(id)) return;
    await noteTenant(deps.db, id);
    noted.add(id);
  };
  void app.register((internal, _opts, done) => {
    installServiceIdentity(internal, deps.service);
    internal.addHook("preHandler", async (request) => {
      const id = (request.query as { tenant_id?: unknown }).tenant_id;
      if (typeof id !== "string" || !isTenantId(id) || noted.has(id)) return;
      // Only an event the tenants module knows: a made-up id must not grow the list.
      if ((await deps.tenants.byId(id)) !== null) await note(id);
    });
    internalRoutes(internal, deps);
    devRoutes(internal, deps);
    done();
  });
  void app.register((event, _opts, done) => {
    installTenancy(event, deps.tenants);
    event.addHook("preHandler", async (request) => note(request.tenant?.tenant_id));
    runRoutes(event, deps);
    teamRoutes(event, deps);
    resultRoutes(event, deps);
    privacyRoutes(event, deps);
    done();
  });
  return app;
}
