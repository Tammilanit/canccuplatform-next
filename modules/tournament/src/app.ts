/** The tournament's Fastify app: health, its API and pages on an event's hostname. */
import Fastify from "fastify";
import type { FastifyInstance } from "fastify";
import { install, installTenancy } from "@canccu/kit/fastify";
import { noteTenant } from "./db.js";
import type { AppDeps } from "./http.js";
import { cloneRoutes } from "./clone.js";
import { privacyRoutes } from "./privacy.js";
import { finalsRoutes } from "./routes-finals.js";
import { meRoutes } from "./routes-me.js";
import { playerRoutes } from "./routes-players.js";
import { sessionRoutes } from "./routes-sessions.js";
import { tournamentRoutes } from "./routes-tournaments.js";

export function buildApp(deps: AppDeps): FastifyInstance {
  // One trusted hop, Caddy: request.ip is the address Caddy appended, never one a client sent.
  const app = Fastify({ logger: false, trustProxy: (_address: string, hop: number) => hop === 0 });
  install(app, { health: deps.health });
  void app.register((event, _opts, done) => {
    installTenancy(event, deps.tenants);
    const noted = new Set<string>();
    // The scheduler and the upkeep reach an event from its first request on.
    event.addHook("preHandler", async (request) => {
      const id = request.tenant?.tenant_id;
      if (id === undefined || noted.has(id)) return;
      await noteTenant(deps.db, id);
      noted.add(id);
    });
    tournamentRoutes(event, deps);
    sessionRoutes(event, deps);
    playerRoutes(event, deps);
    meRoutes(event, deps);
    finalsRoutes(event, deps);
    privacyRoutes(event, deps);
    cloneRoutes(event, deps);
    done();
  });
  return app;
}
