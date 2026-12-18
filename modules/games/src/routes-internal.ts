/**
 * The bot's reads (contracts/games.md, For the bot): Discord's list as ids, names and aliases,
 * by version, and the event's entries with their status, so the bot matches as games do. Screen
 * reads the entries too, for each game's art and status, and the surges on now (#1265).
 */
import type { FastifyInstance } from "fastify";
import { gameView } from "./model.js";
import { inTenant, serviceOf } from "./http.js";
import type { AppDeps } from "./http.js";
import { listForBot, listVersion } from "./list.js";
import { entries, version } from "./store.js";
import { liveSurges } from "./surges-live.js";

export function internalRoutes(app: FastifyInstance, deps: AppDeps): void {
  app.get("/internal/games/list", async (request) => {
    serviceOf(request, "bot");
    const since = Number((request.query as { since_version?: string }).since_version ?? -1);
    return deps.db.global(async (c) => {
      const v = await listVersion(c);
      // The list is about 2 MB as the bot needs it: sent again only when it changed.
      if (since === v) return { version: v, unchanged: true };
      return listForBot(c);
    });
  });

  app.get<{ Querystring: { tenant_id?: string } }>("/internal/games/catalogue", async (request) => {
    serviceOf(request, "bot", "screen");
    return inTenant(deps, request, () =>
      deps.db.tenant(async (c) => ({
        catalogue_version: await version(c),
        games: (await entries(c, true)).map(gameView),
      })),
    );
  });

  app.get<{ Querystring: { tenant_id?: string } }>(
    "/internal/games/surges/live",
    async (request) => {
      serviceOf(request, "screen");
      return inTenant(deps, request, () =>
        deps.db.tenant(async (c) => ({ surges: await liveSurges(c) })),
      );
    },
  );
}
