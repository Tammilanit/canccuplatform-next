/** An entry of the event's catalogue and the `Game` the contract returns (contracts/games.md). */
import type { ListGame } from "./list.js";
import { listStoreLinks } from "./stores.js";
import type { StoreLink } from "./stores.js";
import { wikiView } from "./wiki.js";
import type { WikiSetting, WikiView } from "./wiki.js";

export const ART_PATH = "/api/games/art/";

/** A copy of a picture on the event's files, with its own size (the L3 note: drawn ≤ 1.5×). */
export interface Picture {
  url: string;
  width: number;
  height: number;
}
interface StoredPicture {
  file: string;
  width: number;
  height: number;
}

export type Status = "active" | "hidden" | "merged";

export interface Entry {
  id: string;
  list_id: string;
  name: string;
  own_name: string | null;
  application_ids: string[];
  name_aliases: string[];
  added_application_ids: string[];
  added_aliases: string[];
  steam_sku: string | null;
  store_ids: Record<string, string>;
  status: Status;
  merged_into: string | null;
  featured_position: number | null;
  ignored_at: Date | null;
  revision: number;
  created_at: Date;
  store_links: StoreLink[] | null;
  /** Whether a note exists; the text itself is read only through the note's own route. */
  has_note: boolean;
  wiki_url: string | null;
  wiki_none: boolean;
  wiki_found: boolean | null;
  wiki_checked_url: string | null;
  /** Joined: the ready copies, Discord's skus, the event's wiki setting. */
  art: { icon?: StoredPicture; cover?: StoredPicture } | null;
  skus: unknown[] | null;
  ev_wiki_main: string | null;
  ev_wiki_pattern: string | null;
  ev_wiki_lan: boolean | null;
}

export interface Game {
  id: string;
  name: string;
  discord: { application_ids: string[]; name_aliases: string[] };
  store_ids: Record<string, string>;
  status: Status;
  merged_into?: string;
  revision: number;
  /** The large picture, or null; never the icon (the L3 note). */
  cover_url: string | null;
  art: { icon: Picture | null; cover: Picture | null };
  store_links: StoreLink[];
  store_links_own: boolean;
  wiki: WikiView | null;
  wiki_choice: "pattern" | "own" | "none";
  has_note: boolean;
}

/** A game's id is fixed by its Discord application id: the same at every event, played or not. */
export const gameIdOf = (listId: string): string => `g_${listId}`;
const GAME_ID = /^g_([0-9]{17,20})$/;
export const listIdOf = (gameId: string): string | null => GAME_ID.exec(gameId)?.[1] ?? null;

const uniq = (xs: string[]): string[] => [...new Set(xs)];

const pictureOf = (p: StoredPicture | undefined): Picture | null =>
  p === undefined ? null : { url: `${ART_PATH}${p.file}`, width: p.width, height: p.height };

export const settingOf = (e: Entry): WikiSetting => ({
  main: e.ev_wiki_main,
  pattern: e.ev_wiki_pattern,
  lan: e.ev_wiki_lan === true,
});

export function gameView(e: Entry): Game {
  const store: Record<string, string> = e.steam_sku === null ? {} : { steam: e.steam_sku };
  const store_ids = { ...store, ...e.store_ids };
  const name = e.own_name ?? e.name;
  const cover = pictureOf(e.art?.cover);
  return {
    id: e.id,
    name: e.own_name ?? e.name,
    discord: {
      application_ids: uniq([...e.application_ids, ...e.added_application_ids]),
      name_aliases: uniq([...e.name_aliases, ...e.added_aliases]),
    },
    store_ids,
    status: e.status,
    ...(e.merged_into === null ? {} : { merged_into: e.merged_into }),
    revision: e.revision,
    cover_url: cover?.url ?? null,
    art: { icon: pictureOf(e.art?.icon), cover },
    store_links: e.store_links ?? listStoreLinks(store_ids.steam, e.skus),
    store_links_own: e.store_links !== null,
    wiki: wikiView(settingOf(e), name, {
      url: e.wiki_url,
      none: e.wiki_none,
      found: e.wiki_found,
      checked_url: e.wiki_checked_url,
    }),
    wiki_choice: e.wiki_url !== null ? "own" : e.wiki_none ? "none" : "pattern",
    has_note: e.has_note,
  };
}

const NO_WIKI: WikiSetting = { main: null, pattern: null, lan: false };

/**
 * A listed game that has not entered this event: what it would be as a new entry. Its art is not
 * copied, so it has none (images come only from the event's hostname).
 */
export function listView(g: ListGame, wiki: WikiSetting = NO_WIKI): Game {
  const steam = g.steam_sku ?? undefined;
  return {
    id: gameIdOf(g.id),
    name: g.name,
    discord: { application_ids: [g.id], name_aliases: uniq([g.name, ...g.aliases]) },
    store_ids: g.steam_sku === null ? {} : { steam: g.steam_sku },
    status: "active",
    revision: 1,
    cover_url: null,
    art: { icon: null, cover: null },
    store_links: listStoreLinks(steam, g.third_party_skus),
    store_links_own: false,
    wiki: wikiView(wiki, g.name, { url: null, none: false, found: null, checked_url: null }),
    wiki_choice: "pattern",
    has_note: false,
  };
}
