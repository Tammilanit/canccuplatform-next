/**
 * The games module's reads for the hot game and Playing now's art (contracts/games.md, For the
 * screens; #1265): the event's entries, each with its art and status, and the surges on now. Each
 * answer is kept per event in Valkey as the bot's are (kept-read.ts, keptRead), so every container
 * draws the same and a games module that is down leaves the boxes as they were for 5 minutes.
 * An event of the games stream drops the kept answer it moves (`gamesMoved`), so a new surge
 * reaches the screens at once; each counted minute marks the surges to be read again (their
 * players and bars), at most every 30 s.
 */
import { tenantKey, withTenant } from "@lanstage/kit";
import type { Kv } from "../kv.js";
import { BOT_REREAD_MS, keptChangesAt, keptRead } from "./kept-read.js";
import { feedLag, lateSince } from "./feed-lag.js";
import type { GameRead, LiveSurge } from "./hot-game.js";

/** Both reads answer null when the games module is down or refuses, so a screen never goes blank. */
export interface GamesSource {
  gamesEntries?: (tenantId: string) => Promise<GameRead[] | null>;
  gamesSurges?: (tenantId: string) => Promise<LiveSurge[] | null>;
}

/** With nothing to say so, each is read again this often: a missed event is caught up. */
const REREAD_MS = 2 * 60_000;
const MARK_MS = 10 * 60_000;

const entriesKey = (): string => tenantKey("screen", "games", "entries");
const surgesKey = (): string => tenantKey("screen", "games", "surges");
const staleKey = (): string => tenantKey("screen", "games", "surges-stale");

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const isGame = (g: unknown): g is GameRead =>
  isObject(g) && typeof g.id === "string" && typeof g.name === "string" && typeof g.status === "string"; // prettier-ignore
// `from` is read during compose (the rise): a bad one would throw there, so it is checked here.
const isFrom = (f: unknown): boolean =>
  f === null || (isObject(f) && typeof f.players === "number" && typeof f.at === "string");
const isSurge = (s: unknown): s is LiveSurge =>
  isObject(s) && isGame(s.game) && typeof s.started_at === "string" && typeof s.players === "number" && isFrom(s.from) && Array.isArray(s.minutes); // prettier-ignore

/** `get` reads a path of the games module as a module, answering its body or null. */
export function gamesReads(get: (path: string) => Promise<unknown>): Required<GamesSource> {
  const q = (tenantId: string) => `?tenant_id=${encodeURIComponent(tenantId)}`;
  return {
    gamesEntries: async (tenantId) => {
      const body = await get(`/internal/games/catalogue${q(tenantId)}`);
      const games = isObject(body) ? body.games : null;
      return Array.isArray(games) ? games.filter(isGame) : null;
    },
    gamesSurges: async (tenantId) => {
      const body = await get(`/internal/games/surges/live${q(tenantId)}`);
      const surges = isObject(body) ? body.surges : null;
      return Array.isArray(surges) ? surges.filter(isSurge) : null;
    },
  };
}

/**
 * What an event of the games or the bot's stream moves: a surge drops the kept surges, a game's
 * change the kept entries and surges (its art, an ignore), a counted minute marks the surges to be read again.
 */
export async function gamesMoved(
  kv: Kv,
  tenant: string,
  type: string,
  data?: unknown,
): Promise<boolean> {
  return withTenant(tenant, async () => {
    if (type.startsWith("games.surge.")) await kv.del(surgesKey());
    // A game ignored or merged keeps its surge on in games: the kept surges go with the entries.
    else if (type.startsWith("games.game.")) await kv.del(entriesKey(), surgesKey());
    else if (type === "bot.presence.counted") {
      // The mark names the minute: it stays until a read holds it (`caughtUp`).
      const at = isObject(data) && typeof data.counted_at === "string" ? data.counted_at : "";
      await kv.set(staleKey(), at, MARK_MS);
    } else return false;
    return true;
  });
}

/**
 * A surge whose newest minute is this far behind the counted one is not being stored (games
 * switched off with the surge open): waiting for it would read games every 30 s for nothing.
 */
const BEHIND_MS = 2 * 60_000;

/**
 * Whether no surge read is still to catch up with the marked minute: each holds it, or is too far
 * behind to (`BEHIND_MS`). A mark with no time is met by any read.
 */
function caughtUp(surges: readonly LiveSurge[], mark: string): boolean {
  const counted = Date.parse(mark);
  if (Number.isNaN(counted)) return true;
  return surges.every((s) => {
    const newest = s.minutes.at(-1)?.at;
    if (newest === undefined) return true;
    const at = Date.parse(newest);
    return at >= counted || at < counted - BEHIND_MS;
  });
}

export interface GamesFacts {
  /** By game id; null while the entries could not be read. */
  entries: Map<string, GameRead> | null;
  surges: LiveSurge[] | null;
  changesAt: number | null;
}

/** The reads `wants` names, in the event's tenant context. */
export async function readGames(
  kv: Kv,
  sources: GamesSource,
  tenant: string,
  nowMs: number,
  wants: { entries: boolean; surges: boolean },
): Promise<GamesFacts> {
  const changes: number[] = [];
  const late: (number | null)[] = [];
  let entries: GamesFacts["entries"] = null;
  if (wants.entries && sources.gamesEntries !== undefined) {
    const read = sources.gamesEntries;
    const { answer, kept, retryAt } = await keptRead(kv, entriesKey(), () => read(tenant), (k) => nowMs - k.read_at >= REREAD_MS, nowMs); // prettier-ignore
    entries = answer === null ? null : new Map(answer.map((g) => [g.id, g]));
    late.push(lateSince(kept));
    const at = keptChangesAt(kept, answer !== null, nowMs, REREAD_MS, retryAt);
    if (at !== null) changes.push(at);
  }
  let surges: LiveSurge[] | null = null;
  if (wants.surges && sources.gamesSurges !== undefined) {
    const read = sources.gamesSurges;
    const stale = (await kv.get(staleKey())) !== null;
    const { answer, kept, retryAt } = await keptRead(
      kv,
      surgesKey(),
      async () => {
        const surges = await read(tenant);
        // The bot counts a minute just before games stores it (bot.activities.counted), so a read
        // right after the mark may answer the minute before: the mark stays until one holds it.
        // Read the mark after the read, and clear only that mark: a newer minute's mark set meanwhile stays.
        // A read games did not answer clears it too: the next minute's mark reads again.
        const mark = await kv.get(staleKey());
        if (mark !== null && (surges === null || caughtUp(surges, mark))) await kv.delIfEquals(staleKey(), mark); // prettier-ignore
        return surges;
      },
      (k) => stale || nowMs - k.read_at >= REREAD_MS,
      nowMs,
    );
    surges = answer;
    late.push(lateSince(kept));
    const at = keptChangesAt(kept, answer !== null && answer.length > 0, nowMs, REREAD_MS, retryAt);
    if (at !== null) changes.push(at);
    // Still behind the counted minute: read again at the first chance.
    if (kept !== null && (await kv.get(staleKey())) !== null) changes.push(Math.max(kept.read_at + BOT_REREAD_MS, nowMs + 1)); // prettier-ignore
  }
  // Health's word on the games feed (feed-lag.ts): late since its oldest unanswered read's last answer.
  const since = late.filter((t) => t !== null);
  if (late.length > 0)
    feedLag.note("games", tenant, since.length === 0 ? null : Math.min(...since));
  return { entries, surges, changesAt: changes.length === 0 ? null : Math.min(...changes) };
}
