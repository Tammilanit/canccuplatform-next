/** The games module's Fastify app: health, the API on an event's hostname, the bot's reads. */
import Fastify from "fastify";
import type { FastifyInstance } from "fastify";
import { install, installServiceIdentity, installTenancy } from "@lanstage/kit/fastify";
import type { AppDeps } from "./http.js";
import { artRoutes } from "./art.js";
import { routes } from "./routes.js";
import { linkRoutes } from "./routes-links.js";
import { internalRoutes } from "./routes-internal.js";
import { readinessRoutes } from "./readiness.js";
import { pageRoutes } from "./pages/index.js";

export function buildApp(deps: AppDeps): FastifyInstance {
  // One trusted hop, Caddy: request.ip is the address Caddy appended, never one a client sent.
  const app = Fastify({ logger: false, trustProxy: (_address: string, hop: number) => hop === 0 });
  install(app, { health: deps.health });
  // The Games pages' plain forms: the stars carry nothing but their address, "How you hear it"
  // its two switches.
  app.addContentTypeParser(
    "application/x-www-form-urlencoded",
    { parseAs: "string", bodyLimit: 4096 },
    (_request, body, done) => {
      done(null, Object.fromEntries(new URLSearchParams(String(body))));
    },
  );
  // Internal paths name their tenant in `tenant_id`: the Host is the module's own, never an event's.
  void app.register((internal, _opts, done) => {
    installServiceIdentity(internal, deps.service);
    internalRoutes(internal, deps);
    readinessRoutes(internal, deps);
    done();
  });
  void app.register((event, _opts, done) => {
    installTenancy(event, deps.tenants);
    routes(event, deps);
    linkRoutes(event, deps);
    artRoutes(event, deps);
    // Their own scope, so a page's refusal is a page and the API's stays JSON.
    void event.register((pages, _o, next) => {
      pageRoutes(pages, deps);
      next();
    });
    done();
  });
  return app;
}
