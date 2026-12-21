/**
 * The bot's live counts for `voice_rooms` and `now_playing` (contracts/screen.md, Widgets; the bot's
 * module paths, contracts/bot.md, For the screens): counts only, never who, so none of this is
 * presence data (contracts/tenants.md, Privacy and retention). Kept in Valkey per event, so every
 * container and a restart draw the same rooms and arrows.
 */
import { randomUUID } from "node:crypto";
import { tenantKey, withTenant } from "@lanstage/kit";
import type { Kv } from "../kv.js";
import type { Sources } from "./sources.js";
import { byCount, placeMove, placesBefore } from "./list-move.js";
import { trendOf } from "./stats.js";

/** The bot's players per game, counts only (contracts/bot.md, For the screens). */
export interface BotPlaying {
  available: boolean;
  as_of: string | null;
  /** `application_id`: a game Discord detected while the event has no catalogue (#916). */
  games: {
    game_id: string | null;
    application_id?: string;
    name: string | null;
    player_count: number;
  }[];
  /** The people playing a game past Screen's twelve, each once (asked with `listed`, #1386). */
  others_players?: number;
}

/** The bot's public voice rooms with people in them, counts only. */
export interface BotVoice {
  available: boolean;
  as_of: string | null;
  channels: { channel_id: string; name: string; member_count: number }[];
}

/** A count older than this many intervals no longer says who is in voice now. */
const LIVE_INTERVALS = 3;
/** The bot is read at most this often per event, however many zones and containers build. */
export const BOT_REREAD_MS = 30_000;
/**
 * A kept answer older than this is read again at the next build even without a count: a stopped
 * bot sends none, and its last answer must not stay on the screens.
 */
const BOT_KEEP_MS = 2 * 60_000;
const ANSWER_KEEP_MS = 5 * 60_000;
const KEPT_TTL_MS = 10 * 60_000;
/** The arrows' 20 minutes, with room for the reads' own spacing. */
const HISTORY_MS = 25 * 60_000;
const MAX_ROOMS = 6;
/**
 * As many as the largest box holds; the player draws the rows that fit (player/src/rows-fit.ts).
 * The bot is asked for the people of the games past these (sources.ts, `listed`).
 */
export const MAX_GAMES = 12;
/** A read's claim; one a container died holding frees itself then. */
const CLAIM_MS = 5_000;
/**
 * A read ends by this, answered or not, so its write lands while the claim holds: the 1.5 s read
 * timeout (sources.ts) is the socket's idle time, and a bot that trickles its answer would let a
 * waiting zone take the lapsed claim and read too, two history entries for one minute (#1328).
 */
const READ_DEADLINE_MS = 4_000;
/** A zone that lost the claim looks for the winner's answer this often, at most the claim's life. */
const WAIT_POLL_MS = 100;
/**
 * A zone that waited out the claim draws what it has, and is built again this soon after: by then
 * a zone that took the lapsed claim has written (#1413).
 */
const WAITED_OUT_RETRY_MS = 2 * CLAIM_MS;

export interface VoiceRoom {
  /** Rooms may share a name; the kept counts and the sort's tie-break go by this. */
  channel_id: string;
  name: string;
  member_count: number;
}
export interface VoiceCount {
  at: number;
  interval_seconds: number;
  rooms: VoiceRoom[];
}

const voiceKey = (): string => tenantKey("screen", "voice", "counted");
const voiceReadKey = (): string => tenantKey("screen", "voice", "read");
const voiceHistoryKey = (): string => tenantKey("screen", "voice", "counts");

/** One count of the rooms, for their moves: members by channel id. */
interface RoomsCount {
  at: number;
  rooms: Record<string, number>;
}
const playingReadKey = (): string => tenantKey("screen", "playing", "read");
const playingStaleKey = (): string => tenantKey("screen", "playing", "stale");
const playingHistoryKey = (): string => tenantKey("screen", "playing", "counts");

const isCount = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0;

function roomsOf(list: unknown): VoiceRoom[] | null {
  if (!Array.isArray(list)) return null;
  const rooms = list.map((r: unknown) => {
    const { channel_id, name, member_count } = (r ?? {}) as Record<string, unknown>;
    return typeof channel_id === "string" && typeof name === "string" && isCount(member_count)
      ? { channel_id, name, member_count }
      : null;
  });
  return rooms.every((r) => r !== null) ? rooms : null;
}

/** A `bot.voice.counted` payload as rooms by name and count, or null when it is not one. */
export function voiceOf(data: Record<string, unknown>): VoiceCount | null {
  const at = typeof data.counted_at === "string" ? Date.parse(data.counted_at) : NaN;
  const rooms = roomsOf(data.rooms);
  if (!Number.isFinite(at) || !isCount(data.interval_seconds) || rooms === null) return null;
  return { at, interval_seconds: data.interval_seconds, rooms };
}

/** Keep the latest count; every container hears the event and writes the same value. */
export async function keepVoice(kv: Kv, tenant: string, c: VoiceCount): Promise<void> {
  const liveMs = LIVE_INTERVALS * c.interval_seconds * 1000;
  await withTenant(tenant, async () => {
    await kv.set(voiceKey(), JSON.stringify(c), liveMs);
    await keepRooms(kv, c.at, c.rooms);
  });
}

/** Kept 25 minutes for the moves, as Playing now's counts are. */
async function keepRooms(kv: Kv, at: number, rooms: readonly VoiceRoom[]): Promise<void> {
  const counts = Object.fromEntries(rooms.map((r) => [r.channel_id, r.member_count]));
  await kv.addExpiring(voiceHistoryKey(), JSON.stringify({ at, rooms: counts }), at + HISTORY_MS);
}

async function roomsHistory(kv: Kv, nowMs: number): Promise<RoomsCount[]> {
  return (await kv.live(voiceHistoryKey(), nowMs)).map((m) => JSON.parse(m) as RoomsCount);
}

/**
 * The `voice_rooms` view-model: at most six rooms, busiest first, each with its move once 20
 * minutes of counts are kept; null with none.
 */
export function voiceView(
  rooms: readonly VoiceRoom[],
  history: readonly RoomsCount[] = [],
  nowMs = 0,
): Record<string, unknown> | null {
  if (rooms.length === 0) return null;
  const before = placesBefore(history, (c) => c.rooms, nowMs);
  const sorted = byCount(
    rooms,
    (r) => r.member_count,
    (r) => r.channel_id,
    before,
  );
  const shown = sorted.slice(0, MAX_ROOMS).map(({ channel_id, name, member_count }, i) => ({ name, member_count, ...(before === undefined ? {} : placeMove(i + 1, before.get(channel_id))) })); // prettier-ignore
  return { rooms: shown };
}

interface Kept<T> {
  answer: T | null;
  /** The last read, answered or not: the 30 s count from it. */
  read_at: number;
  /** The last read the bot answered: its answer is drawn for at most 5 minutes after. */
  answered_at: number;
}

/**
 * The bot's answer as kept for the event, read again when `due` says so but never sooner than
 * 30 s after the last read, answered or not. A failed read keeps what was read before, drawn at
 * most 5 minutes past its own read, so a bot that stays unreachable leaves the box empty.
 * `fresh`: this call read the bot. `retryAt`: set when this call waited out another zone's claim
 * and drew what it had, the time to build again (for `keptChangesAt`).
 */
export async function keptRead<T>(
  kv: Kv,
  key: string,
  read: () => Promise<T | null>,
  due: (kept: Kept<T>) => boolean,
  nowMs: number,
): Promise<{ answer: T | null; fresh: boolean; kept: Kept<T> | null; retryAt?: number }> {
  let seen = await kv.get(key);
  let kept = keptOf<T>(seen);
  if (kept !== null && (nowMs - kept.read_at < BOT_REREAD_MS || !due(kept)))
    return drawn(kept, false, nowMs);
  // One claim (SET NX PX) per read, also the first: zones built at once, on one container or
  // several, would each read the bot and each add an entry to a trend's history (#1328, #1386).
  // The holder reads only if the kept answer is still the one it saw: a winner writes before it
  // lets go. The others wait for the winner's answer rather than draw the old one (#1369).
  const claim = `${key}:claim`;
  const token = randomUUID();
  // A kept answer dropped meanwhile (`gamesMoved`) is no winner's write: nothing is kept now.
  const moved = (now: string | null): boolean => {
    if (now !== null) return now !== seen;
    seen = kept = null;
    return false;
  };
  for (let waited = 0; ; waited += WAIT_POLL_MS) {
    if (await kv.setIfAbsent(claim, token, CLAIM_MS)) {
      try {
        const now = await kv.get(key);
        if (moved(now)) return drawn(keptOf<T>(now), false, nowMs);
        const answer = await withDeadline(read());
        const next: Kept<T> =
          answer === null
            ? { answer: kept?.answer ?? null, read_at: nowMs, answered_at: kept?.answered_at ?? 0 }
            : { answer, read_at: nowMs, answered_at: nowMs };
        await kv.set(key, JSON.stringify(next), KEPT_TTL_MS);
        return drawn(next, true, nowMs);
      } finally {
        // A read that threw lets go too, so a waiting zone reads instead of waiting it out.
        await kv.delIfEquals(claim, token);
      }
    }
    const now = await kv.get(key);
    if (moved(now)) return drawn(keptOf<T>(now), false, nowMs);
    // A winner that never wrote (its container died): what is kept, and a build again soon.
    if (waited >= CLAIM_MS)
      return { ...drawn(kept, false, nowMs), retryAt: nowMs + WAITED_OUT_RETRY_MS };
    await new Promise((resolve) => setTimeout(resolve, WAIT_POLL_MS));
  }
}

/** `read`'s answer, or null (a failed read) once `READ_DEADLINE_MS` passed. */
async function withDeadline<T>(read: Promise<T | null>): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => {
      resolve(null);
    }, READ_DEADLINE_MS);
  });
  try {
    return await Promise.race([read, late]);
  } finally {
    clearTimeout(timer);
  }
}

const keptOf = <T>(raw: string | null): Kept<T> | null =>
  raw === null ? null : (JSON.parse(raw) as Kept<T>);

/** What `keptRead` draws of `kept` at `nowMs`: nothing past 5 minutes after its last answer. */
function drawn<T>(kept: Kept<T> | null, read: boolean, nowMs: number) {
  if (kept === null || nowMs - kept.answered_at > ANSWER_KEEP_MS)
    return { answer: null, fresh: read, kept };
  return { answer: kept.answer, fresh: read && kept.answered_at === nowMs, kept };
}

/**
 * When a kept answer must be looked at again with no event to say so: its re-read (`rereadMs`
 * after the last read) or its drop (5 minutes after the last answer), whichever comes first, or
 * `retryAt` (keptRead's) when sooner. Zones rebuild only on events and these times, so without it
 * a stopped feed or a down bot would leave the last answer drawn.
 */
export function keptChangesAt(
  kept: Kept<unknown> | null,
  drawn: boolean,
  nowMs: number,
  rereadMs: number,
  retryAt?: number,
): number | null {
  const next = keptNext(kept, drawn, nowMs, rereadMs);
  if (retryAt === undefined) return next;
  return next === null ? retryAt : Math.min(next, retryAt);
}

function keptNext(
  kept: Kept<unknown> | null,
  drawn: boolean,
  nowMs: number,
  rereadMs: number,
): number | null {
  // Nothing drawn: nothing to re-read or drop; the next count or event builds the zone again.
  if (kept === null || !drawn) return null;
  const drop = kept.answered_at + ANSWER_KEEP_MS + 1;
  const next = Math.min(kept.read_at + rereadMs, drop);
  return next > nowMs ? next : nowMs + BOT_REREAD_MS;
}

/**
 * The `voice_rooms` view-model at `nowMs`, read in the event's tenant context: the latest
 * `bot.voice.counted` while it is live, else the bot's module read (after a restart, before the
 * first minute's count, or once the counts stopped). `changesAt`: when the kept count stops being
 * live, so the zone is built again and falls back then.
 */
export async function readVoice(
  kv: Kv,
  sources: Sources,
  tenant: string,
  nowMs: number,
): Promise<{ view: Record<string, unknown> | null; changesAt: number | null }> {
  const raw = await kv.get(voiceKey());
  const counted = raw === null ? null : (JSON.parse(raw) as VoiceCount);
  const until =
    counted === null ? 0 : counted.at + LIVE_INTERVALS * counted.interval_seconds * 1000;
  if (counted !== null && nowMs <= until) return { view: voiceView(counted.rooms, await roomsHistory(kv, nowMs), nowMs), changesAt: until + 1 }; // prettier-ignore
  const { answer, fresh, kept, retryAt } = await keptRead<BotVoice>(
    kv,
    voiceReadKey(),
    () => sources.botVoice(tenant),
    () => true,
    nowMs,
  );
  const rooms = answer?.available === true ? (roomsOf(answer.channels) ?? []) : [];
  if (fresh && answer !== null) await keepRooms(kv, nowMs, rooms);
  return {
    view: voiceView(rooms, await roomsHistory(kv, nowMs), nowMs),
    changesAt: keptChangesAt(kept, answer !== null, nowMs, BOT_REREAD_MS, retryAt),
  };
}

/** `bot.presence.counted`: players per game are read again at the next build. */
export async function playingMoved(kv: Kv, tenant: string): Promise<void> {
  await withTenant(tenant, () => kv.set(playingStaleKey(), "1", BOT_KEEP_MS));
}

/** One read of players per game, for the arrows: by game id, `""` for the unmatched entry. */
export interface PlayingCount {
  at: number;
  games: Record<string, number>;
}

type Game = BotPlaying["games"][number];

/**
 * A game's key in the kept counts: its catalogue id, or for a game Discord detected while the
 * event has no catalogue (#916) its application id, which cannot meet a catalogue id; "" for the
 * unmatched activities.
 */
function keyOf(g: Game): string {
  if (g.game_id !== null) return g.game_id;
  return g.application_id === undefined ? "" : `discord:${g.application_id}`;
}

/** The kept counts without the unmatched activities, which have no row to move. */
const namedOnly = (games: Record<string, number>): Record<string, number> =>
  Object.fromEntries(Object.entries(games).filter(([key]) => key !== ""));

/**
 * The `now_playing` view-model: up to twelve busiest games, each with its trend once 20 minutes
 * of reads are kept, and the people playing any other game as `others` (with how many games past
 * the twelfth it holds): `people`, the bot's count of them, each once; without it the players of
 * those games added up. The games are the catalogue's, or Discord's detected ones while the event
 * has none; free text never reaches a screen (contracts/bot.md, Who plays what); null while nobody
 * plays.
 */
export function playingView(
  games: readonly Game[],
  history: readonly PlayingCount[],
  nowMs: number,
  people?: number,
): Record<string, unknown> | null {
  const sorted = [...history].sort((a, b) => a.at - b.at);
  const before = placesBefore(sorted, (c) => namedOnly(c.games), nowMs);
  const named = games.filter((g) => keyOf(g) !== "" && g.name !== null && g.player_count > 0);
  // Which twelve by count and key, as the bot cuts them for `people` (contracts/bot.md, For the
  // screens); only their order keeps a tie's order before, so the cut and the count agree.
  const cut = byCount(named, (g) => g.player_count, keyOf, undefined).slice(0, MAX_GAMES);
  const shown = byCount(cut, (g) => g.player_count, keyOf, before);
  const all = games.reduce((sum, g) => sum + g.player_count, 0);
  if (all === 0) return null;
  const others = isCount(people) ? people : all - shown.reduce((sum, g) => sum + g.player_count, 0); // prettier-ignore
  const listed = shown.map((g, i) => {
    const key = keyOf(g);
    const move = before === undefined ? {} : placeMove(i + 1, before.get(key));
    const trend = trendOf(sorted, (c) => c.games[key] ?? 0, nowMs);
    const id = g.application_id === undefined ? {} : { application_id: g.application_id };
    // An absent trend, never an undefined one: the fingerprint and the player read the same JSON.
    return { game_id: g.game_id, ...id, name: g.name, players: g.player_count, ...(trend === undefined ? {} : { trend }), ...move }; // prettier-ignore
  });
  // How many games `others` holds (#1088): the player's "+N more games" counts them with the rows
  // it folds, as it cannot see them.
  const unlisted = named.length - shown.length;
  const rest = { players: others, ...(unlisted > 0 ? { game_count: unlisted } : {}) };
  return { available: true, games: listed, ...(others > 0 ? { others: rest } : {}) };
}

/**
 * The `now_playing` view-model at `nowMs`, read in the event's tenant context: the bot's module
 * read, again after `bot.presence.counted` or once two minutes old, at most every 30 s; each read
 * kept 25 minutes for the arrows.
 */
export async function readNowPlaying(
  kv: Kv,
  sources: Sources,
  tenant: string,
  nowMs: number,
): Promise<{ view: Record<string, unknown> | null; changesAt: number | null }> {
  const stale = (await kv.get(playingStaleKey())) !== null;
  const { answer, fresh, kept, retryAt } = await keptRead<BotPlaying>(
    kv,
    playingReadKey(),
    async () => {
      // The mark goes before the read: a count that lands meanwhile marks it again.
      if (stale) await kv.del(playingStaleKey());
      return sources.botPlaying(tenant);
    },
    (kept) => stale || nowMs - kept.read_at >= BOT_KEEP_MS,
    nowMs,
  );
  const changesAt = keptChangesAt(kept, answer !== null, nowMs, BOT_KEEP_MS, retryAt);
  if (answer === null || !answer.available) return { view: null, changesAt };
  if (fresh) {
    const games = Object.fromEntries(answer.games.map((g) => [keyOf(g), g.player_count]));
    await kv.addExpiring(playingHistoryKey(), JSON.stringify({ at: nowMs, games }), nowMs + HISTORY_MS); // prettier-ignore
  }
  const history = (await kv.live(playingHistoryKey(), nowMs)).map((m) => JSON.parse(m) as PlayingCount); // prettier-ignore
  return { view: playingView(answer.games, history, nowMs, answer.others_players), changesAt };
}
