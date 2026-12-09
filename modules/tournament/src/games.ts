/**
 * The session's game (contracts/tournament.md, Sessions; D15, D33, L6): the games catalogue's game
 * when it has it; else a name and art found by the tournament's own chain (a pasted Steam store
 * link, then a Steam store search by name), which the crew may replace by pasting another link.
 */
import { request as httpRequest } from "node:http";
import { invalid } from "./errors.js";
import { readArtLink } from "./game-art.js";
import type { AppDeps } from "./http.js";

export interface CatalogueGame {
  id: string;
  name: string;
  cover_url: string | null;
}

/** The event's active catalogue games; null when the games module does not answer. */
export interface Games {
  catalogue(host: string, q?: string): Promise<CatalogueGame[] | null>;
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

export function httpGames(gamesUrl: string, fetchFn: typeof fetch = fetch): Games {
  const base = gamesUrl.replace(/\/+$/, "");
  return {
    catalogue: (host, q) =>
      base === ""
        ? Promise.resolve(null)
        : new Promise((resolve) => {
            const url = `${base}/api/games/catalogue${q === undefined || q === "" ? "" : `?q=${encodeURIComponent(q)}`}`;
            const req = httpRequest(url, { headers: { host }, timeout: 3000 }, (res) => {
              const chunks: Buffer[] = [];
              res.on("data", (c: Buffer) => chunks.push(c));
              res.on("end", () => {
                try {
                  const body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as {
                    games?: { id?: unknown; name?: unknown; cover_url?: unknown }[];
                  };
                  if (res.statusCode !== 200) {
                    resolve(null);
                    return;
                  }
                  resolve(
                    (body.games ?? [])
                      .filter((g) => typeof g.id === "string" && typeof g.name === "string")
                      .map((g) => ({
                        id: g.id as string,
                        name: g.name as string,
                        cover_url: typeof g.cover_url === "string" ? g.cover_url : null,
                      })),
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
          }),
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
  host: string,
  g: GameIn,
  before?: { id?: string | null; name: string; art_url: string | null },
): Promise<GameOut> {
  if (g.id !== null) {
    const list = await deps.games.catalogue(host);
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
