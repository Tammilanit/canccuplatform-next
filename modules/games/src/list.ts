/**
 * Discord's list of detectable applications (contracts/games.md, Tenancy): one list for the
 * platform in `games_list`, refreshed daily (D3 A). A refresh replaces the list in one
 * transaction, so a fetch or a write that fails leaves the last good list as it was.
 */
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { SqlClient } from "@lanstage/kit";

/** Discord's detectable list: no auth, about 25,800 entries and 13.5 MB (checked 2026-12-17). */
export const DISCORD_LIST_URL = "https://discord.com/api/v10/applications/detectable";

export interface ListGame {
  id: string;
  name: string;
  aliases: string[];
  steam_sku: string | null;
  icon_hash: string | null;
  cover_image_hash: string | null;
  third_party_skus: unknown[];
}

/** Where a refresh reads the list from: Discord, or the demo's stand-in file (O5). */
export type ListSource = () => Promise<unknown>;

/** The matching rule's form of a name: trimmed, inner spaces folded, without case. */
export const keyOf = (name: string): string =>
  name.split(/\s+/).filter(Boolean).join(" ").toLowerCase();

const SNOWFLAKE = /^[0-9]{17,20}$/;
const text = (v: unknown): string | null =>
  typeof v === "string" && v.trim() !== "" ? v.trim() : null;

function steamSku(skus: unknown[]): string | null {
  for (const s of skus) {
    if (typeof s !== "object" || s === null) continue;
    const sku = s as Record<string, unknown>;
    if (sku.distributor !== "steam") continue;
    const id = text(sku.sku) ?? text(sku.id);
    if (id !== null && /^[0-9]{1,10}$/.test(id)) return id;
  }
  return null;
}

/** The entries of Discord's answer that name an application; anything else is left out. */
export function parseList(body: unknown): ListGame[] {
  if (!Array.isArray(body)) throw new Error("Discord's list is not an array");
  const out = new Map<string, ListGame>();
  for (const raw of body as unknown[]) {
    if (typeof raw !== "object" || raw === null) continue;
    const r = raw as Record<string, unknown>;
    const id = text(r.id);
    const name = text(r.name);
    if (id === null || !SNOWFLAKE.test(id) || name === null) continue;
    const aliases = Array.isArray(r.aliases)
      ? [...new Set(r.aliases.map(text).filter((a): a is string => a !== null && a !== name))]
      : [];
    const skus = Array.isArray(r.third_party_skus) ? (r.third_party_skus as unknown[]) : [];
    out.set(id, {
      id,
      name: name.slice(0, 80),
      aliases: aliases.map((a) => a.slice(0, 120)).slice(0, 19),
      steam_sku: steamSku(skus),
      icon_hash: text(r.icon_hash),
      cover_image_hash: text(r.cover_image_hash),
      third_party_skus: skus,
    });
  }
  return [...out.values()];
}

export function discordSource(fetchFn: typeof fetch = fetch): ListSource {
  return async () => {
    const res = await fetchFn(DISCORD_LIST_URL, { signal: AbortSignal.timeout(60_000) });
    if (!res.ok) throw new Error(`Discord's list answered ${res.status}`);
    return res.json();
  };
}

export const fileSource =
  (path: string): ListSource =>
  async () =>
    JSON.parse(await readFile(path, "utf8")) as unknown;

/** A Discord icon or cover link of the art order: its application id and the picture's hash. */
const DISCORD_ART =
  /^https:\/\/cdn\.discordapp\.com\/app-icons\/[0-9]{17,20}\/([A-Za-z0-9_]{1,64})\.png(\?|$)/;

/**
 * The stand-in list's art: its games are invented and their ids fake (O5), and a fake Steam id
 * may be a real game's, so nothing is fetched. A Discord icon or cover link reads the demo's own
 * invented picture named by its hash (`games-art/<hash>.png` or `.jpg` beside the list); every
 * other link, Steam's among them, answers nothing, as a source with no such picture would.
 */
export const fileArt =
  (listPath: string) =>
  async (url: string): Promise<Buffer | null> => {
    const hash = DISCORD_ART.exec(url)?.[1];
    if (hash === undefined) return null;
    for (const ext of [".png", ".jpg"]) {
      const bytes = await readFile(join(dirname(listPath), "games-art", `${hash}${ext}`)).catch(
        () => null,
      );
      if (bytes !== null) return bytes;
    }
    return null;
  };

export interface RefreshResult {
  ok: boolean;
  version: number;
  changed: boolean;
  error?: string;
}

const MIN_ENTRIES = 1;

/**
 * Reads the list and, when it differs from the stored one, replaces it and bumps the version.
 * An empty or broken answer is a failed refresh: it is recorded, and the last good list stays.
 */
export async function refreshList(
  global: <T>(fn: (c: SqlClient) => Promise<T>) => Promise<T>,
  source: ListSource,
  now: Date,
): Promise<RefreshResult> {
  let games: ListGame[];
  try {
    games = parseList(await source());
    if (games.length < MIN_ENTRIES) throw new Error("Discord's list is empty");
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    const version = await global(async (c) => {
      const { rows } = await c.query(
        `UPDATE games_list_state SET attempted_at = $1, last_error = $2 RETURNING version`,
        [now, error.slice(0, 500)],
      );
      return (rows[0] as { version: number }).version;
    });
    return { ok: false, version, changed: false, error };
  }
  return global(async (c) => {
    const { rows } = await c.query(`SELECT version FROM games_list_state FOR UPDATE`, []);
    const before = (rows[0] as { version: number }).version;
    const same = await sameAsStored(c, games);
    if (!same) {
      await c.query(`DELETE FROM games_list`, []);
      for (let i = 0; i < games.length; i += 500) {
        const part = games.slice(i, i + 500);
        await c.query(
          `INSERT INTO games_list (id, name, aliases, keys, steam_sku, icon_hash, cover_image_hash, third_party_skus)
           SELECT g.id, g.name, ARRAY(SELECT jsonb_array_elements_text(g.aliases)),
                  ARRAY(SELECT jsonb_array_elements_text(g.keys)), g.steam_sku, g.icon_hash,
                  g.cover_image_hash, g.third_party_skus
           FROM jsonb_to_recordset($1::jsonb) AS g(id text, name text, aliases jsonb, keys jsonb,
             steam_sku text, icon_hash text, cover_image_hash text, third_party_skus jsonb)`,
          [JSON.stringify(part.map((g) => ({ ...g, keys: keysOf(g) })))],
        );
      }
    }
    const version = same ? before : before + 1;
    await c.query(
      `UPDATE games_list_state SET version = $1, refreshed_at = $2, attempted_at = $2,
         entries = $3, last_error = NULL`,
      [version, now, games.length],
    );
    return { ok: true, version, changed: !same };
  });
}

export const keysOf = (g: Pick<ListGame, "name" | "aliases">): string[] => [
  ...new Set([g.name, ...g.aliases].map(keyOf).filter((k) => k !== "")),
];

/**
 * Whether the stored list holds exactly these entries, every column compared: art hashes and other
 * stores' skus alone are a change too, since art and store links read them.
 */
async function sameAsStored(c: SqlClient, games: ListGame[]): Promise<boolean> {
  const { rows } = await c.query(
    `WITH given AS (
       SELECT g.id, g.name, ARRAY(SELECT jsonb_array_elements_text(g.aliases)) AS aliases,
              g.steam_sku, g.icon_hash, g.cover_image_hash, g.third_party_skus
       FROM jsonb_to_recordset($1::jsonb) AS g(id text, name text, aliases jsonb, steam_sku text,
         icon_hash text, cover_image_hash text, third_party_skus jsonb)),
     stored AS (
       SELECT id, name, aliases, steam_sku, icon_hash, cover_image_hash, third_party_skus
       FROM games_list)
     SELECT NOT EXISTS (SELECT * FROM given EXCEPT ALL SELECT * FROM stored)
        AND NOT EXISTS (SELECT * FROM stored EXCEPT ALL SELECT * FROM given) AS same`,
    [JSON.stringify(games)],
  );
  return (rows[0] as { same: boolean }).same;
}

export async function listVersion(c: SqlClient): Promise<number> {
  const { rows } = await c.query(`SELECT version FROM games_list_state`, []);
  return (rows[0] as { version: number } | undefined)?.version ?? 0;
}

export async function listGame(c: SqlClient, id: string): Promise<ListGame | null> {
  const { rows } = await c.query(
    `SELECT id, name, aliases, steam_sku, icon_hash, cover_image_hash, third_party_skus
     FROM games_list WHERE id = $1`,
    [id],
  );
  return (rows[0] as ListGame | undefined) ?? null;
}

/** The list game an activity names: its application id first, else its name or an alias. */
export async function matchList(
  c: SqlClient,
  applicationId: string | null,
  name: string,
): Promise<string | null> {
  if (applicationId !== null) {
    const { rows } = await c.query(`SELECT id FROM games_list WHERE id = $1`, [applicationId]);
    if (rows.length > 0) return (rows[0] as { id: string }).id;
  }
  const key = keyOf(name);
  if (key === "") return null;
  const { rows } = await c.query(
    `SELECT id FROM games_list WHERE keys @> ARRAY[$1]::text[] ORDER BY id LIMIT 1`,
    [key],
  );
  return (rows[0] as { id: string } | undefined)?.id ?? null;
}

/** The bot's copy (contracts/games.md, For the bot): every entry's id, name and aliases. */
export async function listForBot(
  c: SqlClient,
): Promise<{ version: number; games: { id: string; name: string; aliases: string[] }[] }> {
  const version = await listVersion(c);
  const { rows } = await c.query(`SELECT id, name, aliases FROM games_list ORDER BY id`, []);
  return { version, games: rows as { id: string; name: string; aliases: string[] }[] };
}
