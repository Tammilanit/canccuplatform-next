/**
 * Reading the catalogue (contracts/games.md, The catalogue): the event's entries in the order,
 * the search over Discord's list, and one game. The ordered list and each search page are kept in
 * Valkey by `catalogue_version` (O4).
 */
import { createHash } from "node:crypto";
import { tenantKey } from "@lanstage/kit";
import type { SqlClient } from "@lanstage/kit";
import { CATALOGUE_TTL_MS } from "./cache.js";
import type { AppDeps } from "./http.js";
import { keyOf, listGame, listVersion } from "./list.js";
import { gameView, listIdOf, listView } from "./model.js";
import type { Entry, Game } from "./model.js";
import { ordered } from "./order.js";
import type { WikiSetting } from "./wiki.js";
import { entries, entry, snapshot, version } from "./store.js";

export interface Catalogue {
  catalogue_version: number;
  /** Main games, in their order (U9 B). */
  featured: string[];
  games: Game[];
}

/** The event's entries in the order: active ones, or every one with `includeHidden`. */
export async function orderedEntries(
  deps: AppDeps,
  tenant: string,
  includeHidden: boolean,
): Promise<{ version: number; games: Entry[] }> {
  const [stored, played, followers] = await Promise.all([
    deps.db.tenant(async (c) => ({
      version: await version(c),
      games: await entries(c, includeHidden),
      snapshot: await snapshot(c),
    })),
    deps.reads.played(tenant),
    deps.reads.followers(tenant),
  ]);
  return {
    version: stored.version,
    games: ordered(stored.games, { played, followers, snapshot: stored.snapshot }),
  };
}

export async function catalogue(
  deps: AppDeps,
  tenant: string,
  includeHidden: boolean,
): Promise<Catalogue> {
  const now = await deps.db.tenant((c) => version(c));
  const key = tenantKey("games", "catalogue", String(now));
  if (!includeHidden) {
    const hit = await deps.cache.get(key);
    if (hit !== null) return JSON.parse(hit) as Catalogue;
  }
  const { version: v, games } = await orderedEntries(deps, tenant, includeHidden);
  const out: Catalogue = {
    catalogue_version: v,
    featured: games
      .filter((g) => g.featured_position !== null && g.status === "active")
      .map((g) => g.id),
    games: games.map(gameView),
  };
  if (!includeHidden && v === now) await deps.cache.set(key, JSON.stringify(out), CATALOGUE_TTL_MS);
  return out;
}

export const PAGE = 50;
export const PAGE_MAX = 100;

export interface SearchPage {
  catalogue_version: number;
  games: Game[];
  /** The `offset` of the next page, or null on the last one. */
  next_offset: number | null;
}

const likeEscaped = (s: string) => s.replace(/[\\%_]/g, (m) => `\\${m}`);

/**
 * Discord's list by name and alias, the closest names first (the same name, then a name that
 * starts so, then the rest by name). Ignored and merged games are left out, unless asked for.
 */
export async function search(
  deps: AppDeps,
  q: string,
  o: { limit: number; offset: number; includeHidden: boolean },
): Promise<SearchPage> {
  const needle = keyOf(q);
  const ids = await deps.db.tenant(async (c) => {
    const v = await version(c);
    const lv = await listVersion(c);
    const digest = createHash("sha256").update(needle).digest("hex").slice(0, 32);
    const parts = [String(v), String(lv), digest, String(o.limit), String(o.offset)];
    return { v, key: tenantKey("games", "search", o.includeHidden ? "all" : "active", ...parts) };
  });
  if (!o.includeHidden) {
    const hit = await deps.cache.get(ids.key);
    if (hit !== null) return JSON.parse(hit) as SearchPage;
  }
  const page = await deps.db.tenant(async (c) => {
    const { rows } = await c.query(
      `SELECT l.id FROM games_list l
       WHERE EXISTS (SELECT 1 FROM unnest(l.keys) k WHERE k LIKE '%' || $1 || '%')
         AND ($4 OR NOT EXISTS (SELECT 1 FROM games_entries e WHERE e.list_id = l.id AND e.status <> 'active'))
       ORDER BY (lower(l.name) = $5) DESC, (lower(l.name) LIKE $1 || '%') DESC, lower(l.name), l.id
       LIMIT $2 OFFSET $3`,
      [likeEscaped(needle), o.limit + 1, o.offset, o.includeHidden, needle],
    );
    const found = (rows as { id: string }[]).map((r) => r.id);
    const wiki = await wikiSetting(c);
    const games: Game[] = [];
    for (const id of found.slice(0, o.limit)) games.push(await gameOfList(c, id, wiki));
    return {
      catalogue_version: ids.v,
      games,
      next_offset: found.length > o.limit ? o.offset + o.limit : null,
    };
  });
  if (!o.includeHidden) await deps.cache.set(ids.key, JSON.stringify(page), CATALOGUE_TTL_MS);
  return page;
}

/** The event's wiki setting, for listed games that have no entry to carry it. */
async function wikiSetting(c: SqlClient): Promise<WikiSetting> {
  const { rows } = await c.query(
    `SELECT wiki_main AS main, wiki_pattern AS pattern, wiki_lan AS lan FROM games_event`,
    [],
  );
  return (rows[0] as WikiSetting | undefined) ?? { main: null, pattern: null, lan: false };
}

async function gameOfList(c: SqlClient, listId: string, wiki: WikiSetting): Promise<Game> {
  const { rows } = await c.query(`SELECT id FROM games_entries WHERE list_id = $1`, [listId]);
  const id = (rows[0] as { id: string } | undefined)?.id;
  const have = id === undefined ? null : await entry(c, id);
  if (have !== null) return gameView(have);
  const g = (await listGame(c, listId)) as NonNullable<Awaited<ReturnType<typeof listGame>>>;
  return listView(g, wiki);
}

/** One game: the event's entry, or a listed game nobody has brought in yet; null for neither. */
export async function oneGame(c: SqlClient, gameId: string): Promise<Game | null> {
  const have = await entry(c, gameId);
  if (have !== null) return gameView(have);
  const listId = listIdOf(gameId);
  const g = listId === null ? null : await listGame(c, listId);
  return g === null ? null : listView(g, await wikiSetting(c));
}
