/**
 * What the Games pages show (#1267): the event's games in the catalogue's order (Main games first,
 * then the most played here), each with its players now and its hours here, the hot game while a
 * surge is on, and the person's follows. Counts only: who plays is read on one game's page.
 */
import type { SqlClient } from "@canccu/kit";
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
}

async function nowCounts(c: SqlClient, at: Date): Promise<Map<string, number>> {
  const { rows } = await c.query(
    `SELECT counts FROM games_minutes WHERE counted_at > $1 ORDER BY counted_at DESC LIMIT 1`,
    [new Date(at.getTime() - NOW_MS)],
  );
  const counts = (rows[0] as { counts: Record<string, number> } | undefined)?.counts ?? {};
  return new Map(Object.entries(counts));
}

/** The game a surge is on for, the latest first; null when none is. */
async function hotGame(c: SqlClient): Promise<{ id: string; players: number } | null> {
  const { rows } = await c.query(
    `SELECT game_id AS id, players FROM games_surges WHERE ended_at IS NULL
     ORDER BY started_at DESC LIMIT 1`,
    [],
  );
  return (rows[0] as { id: string; players: number } | undefined) ?? null;
}

export async function counts(deps: AppDeps, tenant: string): Promise<Counts & { hot: Row | null }> {
  const [cat, live, played] = await Promise.all([
    catalogue(deps, tenant, false),
    deps.db.tenant(async (c) => ({ now: await nowCounts(c, deps.now()), hot: await hotGame(c) })),
    deps.reads.played(tenant),
  ]);
  const hours = new Map(
    [...(played ?? new Map<string, number>())].map(([id, m]) => [id, Math.floor(m / 60)]),
  );
  const games = new Map(cat.games.map((g) => [g.id, g]));
  const base = { games, featured: cat.featured, now: live.now, hours };
  // An ignored or merged game's surge is not shown: it is gone from the event's lists.
  const hotGame_ = live.hot === null ? undefined : games.get(live.hot.id);
  const hot =
    hotGame_ === undefined || live.hot === null
      ? null
      : row(base, hotGame_, live.now.get(hotGame_.id) ?? live.hot.players);
  return { ...base, hot };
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
