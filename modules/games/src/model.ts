/** An entry of the event's catalogue and the `Game` the contract returns (contracts/games.md). */
import type { ListGame } from "./list.js";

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
}

export interface Game {
  id: string;
  name: string;
  discord: { application_ids: string[]; name_aliases: string[] };
  store_ids: Record<string, string>;
  status: Status;
  merged_into?: string;
  revision: number;
}

/** A game's id is fixed by its Discord application id: the same at every event, played or not. */
export const gameIdOf = (listId: string): string => `g_${listId}`;
const GAME_ID = /^g_([0-9]{17,20})$/;
export const listIdOf = (gameId: string): string | null => GAME_ID.exec(gameId)?.[1] ?? null;

const uniq = (xs: string[]): string[] => [...new Set(xs)];

export function gameView(e: Entry): Game {
  const store: Record<string, string> = e.steam_sku === null ? {} : { steam: e.steam_sku };
  return {
    id: e.id,
    name: e.own_name ?? e.name,
    discord: {
      application_ids: uniq([...e.application_ids, ...e.added_application_ids]),
      name_aliases: uniq([...e.name_aliases, ...e.added_aliases]),
    },
    store_ids: { ...store, ...e.store_ids },
    status: e.status,
    ...(e.merged_into === null ? {} : { merged_into: e.merged_into }),
    revision: e.revision,
  };
}

/** A listed game that has not entered this event: what it would be as a new entry. */
export function listView(g: ListGame): Game {
  return {
    id: gameIdOf(g.id),
    name: g.name,
    discord: { application_ids: [g.id], name_aliases: uniq([g.name, ...g.aliases]) },
    store_ids: g.steam_sku === null ? {} : { steam: g.steam_sku },
    status: "active",
    revision: 1,
  };
}
