/** The event's entries and its catalogue version, in the caller's tenant transaction. */
import type { SqlClient } from "@lanstage/kit";
import { conflict } from "./errors.js";
import { listGame } from "./list.js";
import type { ListGame } from "./list.js";
import { gameIdOf, listIdOf } from "./model.js";
import type { Entry } from "./model.js";

/** No LAN reaches it; past it nothing new enters (O3), and the log says so. */
export const MAX_ENTRIES = 5000;

/**
 * An entry with what its view needs: its ready art copies, Discord's skus and the event's wiki
 * setting. The note's text is never selected here: it is read only by the note's own route.
 */
const SELECT = `SELECT e.id, e.list_id, e.name, e.own_name, e.application_ids, e.name_aliases,
    e.added_application_ids, e.added_aliases, e.steam_sku, e.store_ids, e.status, e.merged_into,
    e.featured_position, e.ignored_at, e.revision, e.created_at, e.store_links,
    e.note <> '' AS has_note, e.wiki_url, e.wiki_none, e.wiki_found, e.wiki_checked_url,
    (SELECT jsonb_object_agg(a.kind, jsonb_build_object('file', a.file, 'width', a.width,
       'height', a.height)) FROM games_art a WHERE a.game_id = e.id AND a.state = 'ready') AS art,
    l.third_party_skus AS skus, ev.wiki_main AS ev_wiki_main, ev.wiki_pattern AS ev_wiki_pattern,
    ev.wiki_lan AS ev_wiki_lan
  FROM games_entries e LEFT JOIN games_list l ON l.id = e.list_id LEFT JOIN games_event ev ON true`;

export async function entries(c: SqlClient, includeHidden = false): Promise<Entry[]> {
  const where = includeHidden ? "" : `WHERE e.status = 'active'`;
  const { rows } = await c.query(`${SELECT} ${where} ORDER BY e.id`, []);
  return rows as unknown as Entry[];
}

export async function entry(c: SqlClient, id: string, lock = false): Promise<Entry | null> {
  // The lock takes the entry's row alone; the joined rows are only read.
  if (lock) await c.query(`SELECT 1 FROM games_entries WHERE id = $1 FOR UPDATE`, [id]);
  const { rows } = await c.query(`${SELECT} WHERE e.id = $1`, [id]);
  return (rows[0] as Entry | undefined) ?? null;
}

/** The event's catalogue version; +1 on every change of its catalogue. */
export async function version(c: SqlClient): Promise<number> {
  const { rows } = await c.query(`SELECT catalogue_version FROM games_event`, []);
  return (rows[0] as { catalogue_version: number } | undefined)?.catalogue_version ?? 0;
}

export async function bump(c: SqlClient): Promise<number> {
  const { rows } = await c.query(
    `INSERT INTO games_event (catalogue_version) VALUES (1)
     ON CONFLICT (tenant_id) DO UPDATE SET catalogue_version = games_event.catalogue_version + 1
     RETURNING catalogue_version`,
    [],
  );
  return (rows[0] as { catalogue_version: number }).catalogue_version;
}

export async function snapshot(c: SqlClient): Promise<string[]> {
  const { rows } = await c.query(`SELECT snapshot FROM games_event`, []);
  return (rows[0] as { snapshot: string[] } | undefined)?.snapshot ?? [];
}

/**
 * The listed game `g` as an entry of the event: the one it has, or a new one (`added`). Past the
 * cap nothing new enters: null.
 */
export async function enter(
  c: SqlClient,
  g: ListGame,
  now: Date,
): Promise<{ entry: Entry; added: boolean } | null> {
  const id = gameIdOf(g.id);
  const have = await entry(c, id);
  if (have !== null) return { entry: have, added: false };
  const { rows: count } = await c.query(`SELECT count(*)::int AS n FROM games_entries`, []);
  if ((count[0] as { n: number }).n >= MAX_ENTRIES) return null;
  const { rows } = await c.query(
    `INSERT INTO games_entries (id, list_id, name, application_ids, name_aliases, steam_sku, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT DO NOTHING RETURNING id`,
    [id, g.id, g.name, [g.id], [...new Set([g.name, ...g.aliases])], g.steam_sku, now],
  );
  // Two requests entering one game at once: the other's row stands.
  const made = rows.length > 0;
  return { entry: (await entry(c, id)) as Entry, added: made };
}

/** The entry of `gameId`, entering it from the list when it is a listed game not entered yet. */
export async function entryOrEnter(
  c: SqlClient,
  gameId: string,
  now: Date,
): Promise<{ entry: Entry; added: boolean } | null> {
  const have = await entry(c, gameId, true);
  if (have !== null) return { entry: have, added: false };
  const listId = listIdOf(gameId);
  const g = listId === null ? null : await listGame(c, listId);
  if (g === null) return null;
  const made = await enter(c, g, now);
  if (made === null) throw conflict("catalogue_full", "The event's catalogue is full.");
  return made;
}

/** The entry an identifier already names at this event (any status), if any; null skips one. */
export async function entryByIdentifiers(
  c: SqlClient,
  applicationId: string | null,
  key: string | null,
): Promise<Entry | null> {
  const { rows } = await c.query(
    `SELECT id FROM games_entries
     WHERE status <> 'merged' AND (
       ($1::text IS NOT NULL AND $1 = ANY(application_ids || added_application_ids))
       OR ($2::text IS NOT NULL AND EXISTS (SELECT 1 FROM unnest(name_aliases || added_aliases) a
                  WHERE lower(regexp_replace(btrim(a), '\\s+', ' ', 'g')) = $2)))
     ORDER BY ($1::text IS NOT NULL AND $1 = ANY(application_ids || added_application_ids)) DESC,
       (status = 'hidden') DESC, id
     LIMIT 1`,
    [applicationId, key],
  );
  const id = (rows[0] as { id: string } | undefined)?.id;
  return id === undefined ? null : entry(c, id);
}
