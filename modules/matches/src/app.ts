/** The matches module's Fastify app: health, the crew's API on an event's hostname, the owner's internal API. */
import Fastify from "fastify";
import type { FastifyInstance } from "fastify";
import { install, installServiceIdentity, installTenancy } from "@canccu/kit/fastify";
import { noteTenant } from "./db.js";
import type { AppDeps } from "./http.js";
import { privacyRoutes } from "./privacy.js";
import { internalRoutes } from "./routes-internal.js";
import { resultRoutes } from "./routes-results.js";
import { runRoutes } from "./routes-runs.js";
import { teamRoutes } from "./routes-teams.js";

export function buildApp(deps: AppDeps): FastifyInstance {
  // One trusted hop, Caddy: request.ip is the address Caddy appended, never one a client sent.
  const app = Fastify({ logger: false, trustProxy: (_address: string, hop: number) => hop === 0 });
  install(app, { health: deps.health });
  // Internal paths name their tenant in `tenant_id`: the Host is the module's own, never an event's.
  void app.register((internal, _opts, done) => {
    installServiceIdentity(internal, deps.service);
    internalRoutes(internal, deps);
    done();
  });
  void app.register((event, _opts, done) => {
    installTenancy(event, deps.tenants);
    const noted = new Set<string>();
    // The hourly upkeep reaches an event from its first request on.
    event.addHook("preHandler", async (request) => {
      const id = request.tenant?.tenant_id;
      if (id === undefined || noted.has(id)) return;
      await noteTenant(deps.db, id);
      noted.add(id);
    });
    runRoutes(event, deps);
    teamRoutes(event, deps);
    resultRoutes(event, deps);
    privacyRoutes(event, deps);
    done();
  });
  return app;
}
