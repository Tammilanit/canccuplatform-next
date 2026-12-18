/**
 * What the Games pages read and change as the person who opened them (#1267): their follows in
 * Notify (contracts/notify.md, Per-person channels and follows) and who plays a game, from the bot
 * (contracts/bot.md, Who plays what). Each is the other module's own public API, called with the
 * person's cookie on the event's hostname, so its rules (members only, the follow limit) are its
 * own and games keeps no list of who follows what (contracts/games.md, Following a game).
 */
import type { Logger } from "@canccu/kit";

/** The page's request: the event's hostname and the person's cookie. */
export interface Asker {
  host: string;
  cookie: string;
}

export interface Players {
  /** Platform users playing it now, by name (names are public, 0034). */
  names: string[];
  /** Everyone playing it, also those not listed. */
  count: number;
}

export interface PersonReads {
  /** The game ids the person follows; null while Notify does not answer. */
  follows(a: Asker): Promise<Set<string> | null>;
  /** Follow or unfollow; false when Notify refused it or did not answer. */
  follow(a: Asker, gameId: string, on: boolean): Promise<boolean>;
  /** Who plays the game now; null while the bot does not answer or has no Discord server. */
  players(a: Asker, gameId: string): Promise<Players | null>;
}

const TIMEOUT_MS = 3000;

export function httpPerson(
  o: { botUrl: string; notifyUrl: string; log: Logger },
  fetchFn: typeof fetch = fetch,
): PersonReads {
  const base = (u: string) => u.replace(/\/+$/, "");
  const call = async (a: Asker, url: string, method = "GET"): Promise<Response | null> => {
    try {
      return await fetchFn(url, {
        method,
        headers: { host: a.host, cookie: a.cookie },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (err) {
      o.log.warn({ err, url }, "a Games page read failed: the page goes on without it");
      return null;
    }
  };
  const follows = (id = "") =>
    `${base(o.notifyUrl)}/api/notify/me/follows${id === "" ? "" : `/game/${encodeURIComponent(id)}`}`;
  return {
    follows: async (a) => {
      const res = await call(a, follows());
      if (res === null || !res.ok) return null;
      const body = (await res.json().catch(() => ({}))) as { follows?: unknown };
      if (!Array.isArray(body.follows)) return null;
      const ids = (body.follows as { topic?: unknown; entity_id?: unknown }[])
        .filter((f) => f.topic === "game" && typeof f.entity_id === "string")
        .map((f) => f.entity_id as string);
      return new Set(ids);
    },
    follow: async (a, gameId, on) => {
      const res = await call(a, follows(gameId), on ? "PUT" : "DELETE");
      return res !== null && res.ok;
    },
    players: async (a, gameId) => {
      const url = `${base(o.botUrl)}/api/bot/presence/playing?game_id=${encodeURIComponent(gameId)}`;
      const res = await call(a, url);
      if (res === null || !res.ok) return null;
      const body = (await res.json().catch(() => ({}))) as {
        available?: unknown;
        games?: { game_id?: unknown; player_count?: unknown; players?: { name?: unknown }[] }[];
      };
      if (body.available !== true) return null;
      const g = (body.games ?? []).find((x) => x.game_id === gameId);
      if (g === undefined) return { names: [], count: 0 };
      return {
        names: (g.players ?? [])
          .map((p) => p.name)
          .filter((n): n is string => typeof n === "string"),
        count: typeof g.player_count === "number" ? g.player_count : 0,
      };
    },
  };
}
