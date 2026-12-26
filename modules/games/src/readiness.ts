/**
 * `GET /internal/games/readiness` (contracts/games.md, For admin; #1602): what admin's "Before the
 * doors open" asks of Games. The reader works, when it is on: Games hears who plays only from the
 * bot's counted minutes (`bot.activities.counted`, an empty minute too), so with the bot and its
 * "who plays what" feed on, the newest minute must be fresh. Either switched off asks nothing:
 * Games then has nothing to hear, by choice.
 */
import type { FastifyInstance } from "fastify";
import { onlyAdminReadiness, readinessBody } from "@lanstage/kit";
import type { ReadinessCheck, TenantContext } from "@lanstage/kit";
import { inTenant } from "./http.js";
import type { AppDeps } from "./http.js";

/** As admin's status read: a newest minute older than this is a bot that stopped counting. */
const FRESH_MS = 5 * 60_000;

/** A flag the event never saved is on (contracts/flags.yaml). */
const on = (ctx: TenantContext, flag: string): boolean => ctx.flags[flag] !== false;

export function readerCheck(newest: Date | null, now: Date): ReadinessCheck {
  const ready = newest !== null && now.getTime() - newest.getTime() <= FRESH_MS;
  return {
    id: "games.reader",
    name: "who plays what",
    severity: "minor",
    ready,
    text: "Games does not hear who plays",
    why:
      newest === null
        ? "The bot has counted no players yet, so hot games and the order wait."
        : "The bot stopped counting players, so hot games and the order wait.",
    read_right: "games.catalogue.moderate",
    fix: { href: "/bot/check", label: "Check the bot", right: "bot.connection.read" },
  };
}

export function readinessRoutes(app: FastifyInstance, deps: AppDeps): void {
  app.get<{ Querystring: { tenant_id?: string } }>(
    "/internal/games/readiness",
    async (request) => {
      onlyAdminReadiness(request.service);
      return inTenant(deps, request, async (ctx) => {
        if (!on(ctx, "bot.enabled") || !on(ctx, "bot.presence")) return readinessBody([]);
        const newest = await deps.db.tenant(async (c) => {
          const { rows } = await c.query(`SELECT max(counted_at) AS at FROM games_minutes`);
          return (rows[0] as { at: Date | null } | undefined)?.at ?? null;
        });
        return readinessBody([readerCheck(newest, deps.now())]);
      });
    },
  );
}
