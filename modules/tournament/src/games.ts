/**
 * The session's game (contracts/tournament.md, Sessions; D15, D33, L6): the games catalogue's game
 * when it has it; else a name and art found by the tournament's own chain (a pasted Steam store
 * link, then a Steam store search by name), which the crew may replace by pasting another link.
 */
import { request as httpRequest } from "node:http";
import type { ServiceIdentity } from "@lanstage/kit";
import { invalid } from "./errors.js";
import { readArtLink } from "./game-art.js";
import type { AppDeps } from "./http.js";

export interface CatalogueGame {
  id: string;
  name: string;
  cover_url: string | null;
}

/**
 * A catalogue game's store link, wiki link and the crew's note (#1267, Q5), as the person reading
 * them may: the games API answers the wiki link and the note to members of the event only.
 */
export interface GameLinks {
  store: { store: string; url: string } | null;
  wiki: { url: string; source: string; lan: boolean } | null;
  note: string | null;
}

/** The event's active catalogue games; null when the games module does not answer. */
export interface Games {
  /**
   * In the catalogue's order (D9 A), read as a module with the event's id (contracts/games.md,
   * For Tournament): a guest's read is 403 in a draft, `sign_in` or `venue_only` event (#1418).
   */
  catalogue(tenant: string): Promise<CatalogueGame[] | null>;
  /** One game's links and note, read with the person's cookie; null when games does not answer. */
  links(host: string, cookie: string, gameId: string): Promise<GameLinks | null>;
  /** Cover art for a game the catalogue lacks: from a pasted link, else found by `name`; null: none found. */
  art(name: string, link: string | null): Promise<string | null>;
  /** The bytes behind an art link, for the session's copy (game-art.ts); null: it cannot be read. */
  fetchArt(link: string): Promise<Buffer | null>;
}

const STEAM_APP = /(?:store\.steampowered\.com\/app\/|steam:\/\/store\/)(\d+)/i;
export const steamHeader = (appId: string): string =>
  `https://cdn.cloudflare.steamstatic.com/steam/apps/${appId}/header.jpg`;

/** The art link a person pasted: a Steam store link gives its header image, an https image link stays. */
export function artFromLink(link: string): string | null {
  const app = STEAM_APP.exec(link)?.[1];
  if (app !== undefined) return steamHeader(app);
  try {
    return new URL(link).protocol === "https:" ? link : null;
  } catch {
    return null;
  }
}

/** A person's games read on the event's hostname (the Host header, which fetch cannot set); null unless 200. */
function getJson(url: string, headers: Record<string, string>): Promise<unknown> {
  return new Promise((resolve) => {
    const req = httpRequest(url, { headers, timeout: 3000 }, (res) => {
      const chunks: Buffer[] = [];
      let ended = false;
      res.on("data", (c: Buffer) => chunks.push(c));
      // A connection closed after the headers brings no 'end' and no request 'error', and the
      // request's timeout is gone with its socket: without these the page would wait for Caddy.
      res.on("error", () => {
        resolve(null);
      });
      res.on("close", () => {
        if (!ended) resolve(null);
      });
      res.on("end", () => {
        ended = true;
        try {
          resolve(
            res.statusCode === 200 ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : null,
          );
        } catch {
          resolve(null);
        }
      });
    });
    req.on("timeout", () => req.destroy(new Error("timeout")));
    req.on("error", () => {
      resolve(null);
    });
    req.end();
  });
}

/** A module's read: null unless 200 (the games module is down, or games are off at the event). */
async function serviceJson(
  url: string,
  headers: Record<string, string>,
  fetchFn: typeof fetch,
): Promise<unknown> {
  try {
    const res = await fetchFn(url, { headers, signal: AbortSignal.timeout(3000) });
    return res.status === 200 ? await res.json() : null;
  } catch {
    return null;
  }
}

export function httpGames(
  gamesUrl: string,
  service: ServiceIdentity,
  fetchFn: typeof fetch = fetch,
): Games {
  const base = gamesUrl.replace(/\/+$/, "");
  return {
    catalogue: async (tenant) => {
      if (base === "") return null;
      const url = `${base}/internal/games/catalogue/active?tenant_id=${encodeURIComponent(tenant)}`;
      const body = (await serviceJson(url, service.headers("games"), fetchFn)) as {
        games?: { id?: unknown; name?: unknown; cover_url?: unknown }[];
      } | null;
      if (body === null) return null;
      return (body.games ?? [])
        .filter((g) => typeof g.id === "string" && typeof g.name === "string")
        .map((g) => ({
          id: g.id as string,
          name: g.name as string,
          cover_url: typeof g.cover_url === "string" ? g.cover_url : null,
        }));
    },
    links: async (host, cookie, id) => {
      if (base === "") return null;
      const url = `${base}/api/games/catalogue/${encodeURIComponent(id)}`;
      const [game, note] = await Promise.all([
        getJson(url, { host, cookie }) as Promise<{
          store_links?: { store?: unknown; url?: unknown }[];
          wiki?: GameLinks["wiki"] | null;
        } | null>,
        getJson(`${url}/note`, { host, cookie }) as Promise<{ note?: unknown } | null>,
      ]);
      if (game === null) return null;
      const store = (game.store_links ?? []).find(
        (l) => typeof l.store === "string" && typeof l.url === "string",
      );
      return {
        store:
          store === undefined ? null : { store: store.store as string, url: store.url as string },
        wiki: game.wiki ?? null,
        note: typeof note?.note === "string" && note.note.trim() !== "" ? note.note : null,
      };
    },
    art: async (name, link) => {
      if (link !== null && link !== "") return artFromLink(link);
      try {
        const res = await fetchFn(
          `https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(name)}&l=english&cc=us`,
          { signal: AbortSignal.timeout(3000) },
        );
        if (!res.ok) return null;
        const body = (await res.json()) as { items?: { id?: unknown }[] };
        const id = body.items?.[0]?.id;
        return typeof id === "number" || typeof id === "string" ? steamHeader(String(id)) : null;
      } catch {
        return null;
      }
    },
    fetchArt: (link) => readArtLink(link, fetchFn),
  };
}

export interface GameIn {
  id: string | null;
  name: string;
  art_url: string | null;
  /** What the lead pasted for the art (a Steam store link or an https image); not stored. */
  art_link: string | null;
}
export interface GameOut {
  id: string | null;
  name: string;
  art_url: string | null;
}

/**
 * A catalogue game takes its name from the catalogue and its art stays the catalogue's (null here);
 * an id the catalogue does not know is 400. Any other game keeps its name and gets art: the pasted
 * link, else the art it already has, else what the chain finds from the name.
 */
export async function resolveGame(
  deps: AppDeps,
  tenant: string,
  g: GameIn,
  before?: { id?: string | null; name: string; art_url: string | null },
): Promise<GameOut> {
  if (g.id !== null) {
    const list = await deps.games.catalogue(tenant);
    // An unanswering games module cannot say no: the id stays as sent.
    const hit = list?.find((x) => x.id === g.id);
    if (list !== null && hit === undefined)
      throw invalid("game.id", "is not a game of the event's catalogue");
    if (hit !== undefined) return { id: g.id, name: hit.name, art_url: null };
    // No answer and no name sent: keep the stored name of the same game, never store an empty one.
    if (g.name === "") {
      if (before?.id === g.id && before.name !== "")
        return { id: g.id, name: before.name, art_url: null };
      throw invalid("game.name", "is needed when the catalogue does not answer");
    }
    return { id: g.id, name: g.name, art_url: null };
  }
  if (g.art_link !== null && g.art_link !== "") {
    const art = artFromLink(g.art_link);
    if (art === null)
      throw invalid("game.art", "must be a Steam store link or an https image link");
    return { id: null, name: g.name, art_url: art };
  }
  // The same game as stored keeps its art (even none): a save that leaves the game alone is no change of it.
  if (before !== undefined && before.id === null && before.name === g.name)
    return { id: null, name: g.name, art_url: before.art_url };
  return { id: null, name: g.name, art_url: await deps.games.art(g.name, null) };
}
