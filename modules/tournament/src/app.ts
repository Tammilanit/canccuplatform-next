/** The tournament's Fastify app: health, its API and pages on an event's hostname. */
import Fastify from "fastify";
import type { FastifyInstance } from "fastify";
import { install, installTenancy } from "@lanstage/kit/fastify";
import { noteTenant } from "./db.js";
import type { AppDeps } from "./http.js";
import { cloneRoutes } from "./clone.js";
import { correctionRoutes } from "./corrections.js";
import { artRoutes } from "./game-art.js";
import { pageRoutes } from "./pages/index.js";
import { privacyRoutes } from "./privacy.js";
import { readerRoutes } from "./reader-key.js";
import { finalsRoutes } from "./routes-finals.js";
import { footageBotRoutes, footageRoutes } from "./routes-footage.js";
import { meRoutes } from "./routes-me.js";
import { playerRoutes } from "./routes-players.js";
import { scoringRoutes } from "./routes-scoring.js";
import { screenRoutes } from "./routes-screens.js";
import { screenFeedRoutes } from "./screen-feed.js";
import { adminStatusRoutes } from "./admin-status.js";
import { readinessRoutes } from "./readiness.js";
import { sessionRoutes } from "./routes-sessions.js";
import { tournamentRoutes } from "./routes-tournaments.js";

export function buildApp(deps: AppDeps): FastifyInstance {
  // One trusted hop, Caddy: request.ip is the address Caddy appended, never one a client sent.
  const app = Fastify({ logger: false, trustProxy: (_address: string, hop: number) => hop === 0 });
  install(app, { health: deps.health });
  // JSON, the photos and the pages' plain forms; nothing else is a body here.
  app.removeContentTypeParser("text/plain");
  app.addContentTypeParser(
    "application/x-www-form-urlencoded",
    { parseAs: "string", bodyLimit: 65_536 },
    (_request, body, done) => {
      // A repeated field (checkboxes of one name) becomes a list.
      const form: Record<string, string | string[]> = {};
      for (const [k, v] of new URLSearchParams(body as string)) {
        const had = form[k];
        form[k] = had === undefined ? v : [...(Array.isArray(had) ? had : [had]), v];
      }
      done(null, form);
    },
  );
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
    artRoutes(event, deps);
    playerRoutes(event, deps);
    meRoutes(event, deps);
    finalsRoutes(event, deps);
    scoringRoutes(event, deps);
    screenRoutes(event, deps);
    correctionRoutes(event, deps);
    readerRoutes(event, deps);
    privacyRoutes(event, deps);
    cloneRoutes(event, deps);
    footageRoutes(event, deps);
    pageRoutes(event, deps);
    done();
  });
  // The venue screen's read: a module's call, outside the event's hostname (screen-feed.ts).
  screenFeedRoutes(app, deps);
  adminStatusRoutes(app, deps);
  readinessRoutes(app, deps);
  // The bot's footage from Discord: a module's call too (routes-footage.ts).
  footageBotRoutes(app, deps);
  return app;
}
