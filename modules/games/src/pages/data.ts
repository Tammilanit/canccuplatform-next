/**
 * What the Games pages show (#1267): the event's games in the catalogue's order (Main games first,
 * then the most played here), each with its players now and its hours here, the hot game while a
 * surge is on, and the person's follows. Counts only: who plays is read on one game's page.
 */
import type { SqlClient } from "@lanstage/kit";
import { catalogue } from "../catalogue.js";
import type { AppDeps } from "../http.js";
import type { Game } from "../model.js";
import type { Asker } from "../person.js";

/** A minute older than this is not "now": the bot or Discord stopped counting (E3). */
const NOW_MS = 3 * 60_000;

export interface Row {
  game: Game;
  /** Players in the last counted minute; 0 when nobody, or when nothing was counted lately. */
  now: number;
  /** Player-hours here since the statistics' reset (whole hours). */
  hours: number;
  /** Whether the game has entered the event: played here, a Main game, or ignored. */
  here: boolean;
}

export interface Counts {
  /** The event's active games by id, in the order. */
  games: Map<string, Game>;
  featured: string[];
  now: Map<string, number>;
  hours: Map<string, number>;
  /** The games a surge is on for (the hot badge). */
  hot: Set<string>;
}

async function nowCounts(c: SqlClient, at: Date): Promise<Map<string, number>> {
  const { rows } = await c.query(
    `SELECT counts FROM games_minutes WHERE counted_at > $1 ORDER BY counted_at DESC LIMIT 1`,
    [new Date(at.getTime() - NOW_MS)],
  );
  const counts = (rows[0] as { counts: Record<string, number> } | undefined)?.counts ?? {};
  return new Map(Object.entries(counts));
}

/** The games a surge is on for, the latest first. */
async function surging(c: SqlClient): Promise<{ id: string; players: number }[]> {
  const { rows } = await c.query(
    `SELECT game_id AS id, players FROM games_surges WHERE ended_at IS NULL
     ORDER BY started_at DESC`,
    [],
  );
  return rows as { id: string; players: number }[];
}

export async function counts(
  deps: AppDeps,
  tenant: string,
): Promise<Counts & { hotRow: Row | null }> {
  const [cat, live, played] = await Promise.all([
    catalogue(deps, tenant, false),
    deps.db.tenant(async (c) => ({ now: await nowCounts(c, deps.now()), hot: await surging(c) })),
    deps.reads.played(tenant),
  ]);
  const hours = new Map(
    [...(played ?? new Map<string, number>())].map(([id, m]) => [id, Math.floor(m / 60)]),
  );
  const games = new Map(cat.games.map((g) => [g.id, g]));
  // An ignored or merged game's surge is not shown: it is gone from the event's lists.
  const hot = live.hot.filter((h) => games.has(h.id));
  const base = {
    games,
    featured: cat.featured,
    now: live.now,
    hours,
    hot: new Set(hot.map((h) => h.id)),
  };
  const first = hot[0];
  const hotGame = first === undefined ? undefined : games.get(first.id);
  const hotRow =
    hotGame === undefined || first === undefined
      ? null
      : row(base, hotGame, live.now.get(hotGame.id) ?? first.players);
  return { ...base, hotRow };
}

/** "Players today": the last hours, oldest first, each its highest counted minute. */
export const TODAY_HOURS = 12;
const HOUR_MS = 3600_000;

export interface Today {
  /** One per hour, oldest first, the hour going on last; 0 where nobody played or nothing was counted. */
  hours: number[];
  /** The most players at once over those hours. */
  peak: number;
}

/** One game's hours today, from the minutes games keeps (48 hours, contracts/games.md). */
export async function today(deps: AppDeps, gameId: string): Promise<Today> {
  const at = deps.now().getTime();
  const start = Math.floor(at / HOUR_MS) * HOUR_MS - (TODAY_HOURS - 1) * HOUR_MS;
  const { rows } = await deps.db.tenant((c) =>
    c.query(
      `SELECT floor(extract(epoch FROM counted_at) * 1000 / $3)::bigint AS hour,
         max(coalesce((counts->>$1)::int, 0)) AS players
       FROM games_minutes WHERE counted_at >= $2 GROUP BY 1`,
      [gameId, new Date(start), HOUR_MS],
    ),
  );
  const hours = Array.from({ length: TODAY_HOURS }, () => 0);
  for (const r of rows as { hour: string; players: number }[]) {
    const i = Number(r.hour) - start / HOUR_MS;
    if (i >= 0 && i < TODAY_HOURS) hours[i] = r.players;
  }
  return { hours, peak: Math.max(0, ...hours) };
}

export function row(c: Counts, game: Game, now?: number): Row {
  return {
    game,
    now: now ?? c.now.get(game.id) ?? 0,
    hours: c.hours.get(game.id) ?? 0,
    here: c.games.has(game.id),
  };
}

/** Main games in their order, then the rest of the event's games, most played first. */
export function lists(c: Counts): { featured: Row[]; most: Row[] } {
  const main = new Set(c.featured);
  return {
    featured: c.featured.flatMap((id) => {
      const g = c.games.get(id);
      return g === undefined ? [] : [row(c, g)];
    }),
    most: [...c.games.values()].filter((g) => !main.has(g.id)).map((g) => row(c, g)),
  };
}

/** The request as the person who sent it, for their follows and who plays. */
export const askerOf = (headers: {
  host?: string | undefined;
  cookie?: string | undefined;
}): Asker => ({
  host: headers.host ?? "",
  cookie: headers.cookie ?? "",
});
