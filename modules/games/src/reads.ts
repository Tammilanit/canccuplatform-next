/**
 * The order's two reads (contracts/games.md, The order; D4 A): player-time per game from the bot
 * and followers per game from Notify, counts only. Each answers null while its module does not,
 * and the order then goes on without that key (E2).
 */
import type { Logger, ServiceIdentity } from "@lanstage/kit";

export interface Reads {
  /** Player-minutes per game id since the statistics' reset. */
  played(tenant: string): Promise<Map<string, number> | null>;
  /** Followers per game id. */
  followers(tenant: string): Promise<Map<string, number> | null>;
}

const TIMEOUT_MS = 3000;

async function read(
  url: string,
  headers: Record<string, string>,
  fetchFn: typeof fetch,
  log: Logger,
): Promise<unknown> {
  try {
    const res = await fetchFn(url, { headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!res.ok) throw new Error(`answered ${res.status}`);
    return await res.json();
  } catch (err) {
    log.warn({ err, url }, "an order read failed: the order goes on without it");
    return null;
  }
}

function counts(rows: unknown, id: string, value: string): Map<string, number> | null {
  if (!Array.isArray(rows)) return null;
  const out = new Map<string, number>();
  for (const r of rows as Record<string, unknown>[]) {
    const key = r[id];
    const n = r[value];
    if (typeof key === "string" && typeof n === "number") out.set(key, n);
  }
  return out;
}

export function httpReads(
  o: { botUrl: string; notifyUrl: string; service: ServiceIdentity; log: Logger },
  fetchFn: typeof fetch = fetch,
): Reads {
  const base = (u: string) => u.replace(/\/+$/, "");
  return {
    played: async (tenant) => {
      const url = `${base(o.botUrl)}/internal/bot/games/played?tenant_id=${encodeURIComponent(tenant)}`;
      const body = (await read(url, o.service.headers("bot"), fetchFn, o.log)) as {
        games?: unknown;
      } | null;
      return body === null ? null : counts(body.games, "game_id", "minutes");
    },
    followers: async (tenant) => {
      const url = `${base(o.notifyUrl)}/internal/notify/follows/counts?tenant_id=${encodeURIComponent(tenant)}&topic=game`;
      const body = (await read(url, o.service.headers("notify"), fetchFn, o.log)) as {
        counts?: unknown;
      } | null;
      return body === null ? null : counts(body.counts, "entity_id", "followers");
    },
  };
}
