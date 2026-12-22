/**
 * What the Games pages read and change as the person who opened them (#1267): their follows in
 * Notify (contracts/notify.md, Per-person channels and follows) and who plays a game, from the bot
 * (contracts/bot.md, Who plays what). Each is the other module's own public API, called with the
 * person's cookie on the event's hostname, so its rules (members only, the follow limit) are its
 * own and games keeps no list of who follows what (contracts/games.md, Following a game).
 */
import { request } from "node:http";
import type { Logger } from "@lanstage/kit";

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

/** How the person hears the `game` topic's personal part: Notify's channels (notify.md). */
export interface Hearing {
  push: boolean;
  discord_dm: boolean;
}

/** The part's defaults (topic.ts, GAME_TOPIC): what a person who chose nothing gets. */
export const HEARING_DEFAULTS: Hearing = { push: true, discord_dm: false };

export interface PersonReads {
  /** The game ids the person follows; null while Notify does not answer. */
  follows(a: Asker): Promise<Set<string> | null>;
  /** Follow or unfollow; false when Notify refused it or did not answer. */
  follow(a: Asker, gameId: string, on: boolean): Promise<boolean>;
  /** Who plays the game now; null while the bot does not answer or has no Discord server. */
  players(a: Asker, gameId: string): Promise<Players | null>;
  /** How the person hears a followed game; null while Notify does not answer. */
  hearing(a: Asker): Promise<Hearing | null>;
  /** Saves it; false when Notify refused it or did not answer. */
  setHearing(a: Asker, h: Hearing): Promise<boolean>;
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
function call(url: string, a: Asker, method: string, body?: unknown): Promise<Answer | null> {
  const data = body === undefined ? undefined : JSON.stringify(body);
  const headers: Record<string, string> = { host: a.host, cookie: a.cookie };
  if (data !== undefined) headers["content-type"] = "application/json";
  return new Promise((resolve) => {
    const req = request(url, { method, headers, timeout: TIMEOUT_MS }, (res) => {
      const chunks: Buffer[] = [];
      let ended = false;
      res.on("data", (c: Buffer) => chunks.push(c));
      res.on("end", () => {
        ended = true;
        const ok = (res.statusCode ?? 500) < 300;
        resolve({ ok, body: parsed(chunks) });
      });
      // A connection closed after the headers brings no 'end' and no request 'error', and the
      // request's timeout is gone with its socket: without these the page would wait for Caddy.
      res.on("error", () => {
        resolve(null);
      });
      res.on("close", () => {
        if (!ended) resolve(null);
      });
    });
    req.on("timeout", () => req.destroy(new Error("timeout")));
    req.on("error", () => {
      resolve(null);
    });
    req.end(data);
  });
}

export function httpPerson(o: { botUrl: string; notifyUrl: string; log: Logger }): PersonReads {
  const base = (u: string) => u.replace(/\/+$/, "");
  const ask = async (
    a: Asker,
    url: string,
    method = "GET",
    body?: unknown,
  ): Promise<Answer | null> => {
    const res = await call(url, a, method, body);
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
    hearing: async (a) => {
      const res = await ask(a, `${base(o.notifyUrl)}/api/notify/me`);
      if (res === null || !res.ok) return null;
      const part = (res.body as { channels?: { game?: { personal?: Partial<Hearing> } } } | null)
        ?.channels?.game?.personal;
      return {
        push: typeof part?.push === "boolean" ? part.push : HEARING_DEFAULTS.push,
        discord_dm:
          typeof part?.discord_dm === "boolean" ? part.discord_dm : HEARING_DEFAULTS.discord_dm,
      };
    },
    setHearing: async (a, h) => {
      const channels = { game: { personal: { push: h.push, discord_dm: h.discord_dm } } };
      const res = await ask(a, `${base(o.notifyUrl)}/api/notify/me`, "PATCH", { channels });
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
