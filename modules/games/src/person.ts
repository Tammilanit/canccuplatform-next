/**
 * What the Games pages read and change as the person who opened them (#1267): their follows in
 * Notify (contracts/notify.md, Per-person channels and follows) and who plays a game, from the bot
 * (contracts/bot.md, Who plays what). Each is the other module's own public API, called with the
 * person's cookie on the event's hostname, so its rules (members only, the follow limit) are its
 * own and games keeps no list of who follows what (contracts/games.md, Following a game).
 */
import { request } from "node:http";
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

function parsed(chunks: Buffer[]): unknown {
  if (chunks.length === 0) return null;
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    return null;
  }
}

interface Answer {
  ok: boolean;
  body: unknown;
}

/**
 * One call on the event's hostname. node:http, not fetch: fetch sets its own Host, and Notify and
 * the bot know the event only by it. Null when the module does not answer.
 */
function call(url: string, a: Asker, method: string): Promise<Answer | null> {
  return new Promise((resolve) => {
    const req = request(
      url,
      { method, headers: { host: a.host, cookie: a.cookie }, timeout: TIMEOUT_MS },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("end", () => {
          const ok = (res.statusCode ?? 500) < 300;
          resolve({ ok, body: parsed(chunks) });
        });
      },
    );
    req.on("timeout", () => req.destroy(new Error("timeout")));
    req.on("error", () => {
      resolve(null);
    });
    req.end();
  });
}

export function httpPerson(o: { botUrl: string; notifyUrl: string; log: Logger }): PersonReads {
  const base = (u: string) => u.replace(/\/+$/, "");
  const ask = async (a: Asker, url: string, method = "GET"): Promise<Answer | null> => {
    const res = await call(url, a, method);
    if (res === null) o.log.warn({ url }, "a Games page read failed: the page goes on without it");
    return res;
  };
  const follows = (id = "") =>
    `${base(o.notifyUrl)}/api/notify/me/follows${id === "" ? "" : `/game/${encodeURIComponent(id)}`}`;
  return {
    follows: async (a) => {
      const res = await ask(a, follows());
      const list = (res?.body as { follows?: unknown } | null)?.follows;
      if (res === null || !res.ok || !Array.isArray(list)) return null;
      const ids = (list as { topic?: unknown; entity_id?: unknown }[])
        .filter((f) => f.topic === "game" && typeof f.entity_id === "string")
        .map((f) => f.entity_id as string);
      return new Set(ids);
    },
    follow: async (a, gameId, on) => {
      const res = await ask(a, follows(gameId), on ? "PUT" : "DELETE");
      return res !== null && res.ok;
    },
    players: async (a, gameId) => {
      const url = `${base(o.botUrl)}/api/bot/presence/playing?game_id=${encodeURIComponent(gameId)}`;
      const res = await ask(a, url);
      if (res === null || !res.ok) return null;
      const body = (res.body ?? {}) as {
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
