/**
 * The bot's live counts for `voice_rooms` and `now_playing` (contracts/screen.md, Widgets; the bot's
 * module paths, contracts/bot.md, For the screens): counts, and Playing now's players by nick
 * (#1494), which live only in the kept read and the composed state; the kept counts behind the
 * arrows name nobody, so none of this is presence data (contracts/tenants.md, Privacy and
 * retention). Kept in Valkey per event, so every container and a restart draw the same rooms and
 * arrows.
 */
import { tenantKey, withTenant } from "@lanstage/kit";
import type { Kv } from "../kv.js";
import type { Sources } from "./sources.js";
import { ANSWER_KEEP_MS, BOT_REREAD_MS, keptChangesAt, keptRead } from "./kept-read.js";
import type { Kept } from "./kept-read.js";
import { BOT_GONE_MS, freshnessOf, readBotCounted } from "./fresh.js";
import { byCount, placeMove, placesBefore } from "./list-move.js";
import { busyRoom } from "./live-marks.js";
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
    /** Its players by their nick on the event's Discord, where the bot names any (#1494). */
    names?: string[];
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

/**
 * A kept answer older than this is read again at the next build even without a count: a stopped
 * bot sends none, and its last answer must not stay on the screens.
 */
const BOT_KEEP_MS = 2 * 60_000;
/** The arrows' 20 minutes, with room for the reads' own spacing. */
const HISTORY_MS = 25 * 60_000;
const MAX_ROOMS = 6;
/**
 * As many as the largest box holds; the player draws the rows that fit (player/src/rows-fit.ts).
 * The bot is asked for the people of the games past these (sources.ts, `listed`).
 */
export const MAX_GAMES = 12;
/** The most nicks a game's row carries: the hot game draws five avatars, a banner four. */
const MAX_NAMES = 5;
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

/**
 * Keep the latest count; every container hears the event and writes the same value. Drawn for 15
 * minutes, dimmed with its time past 2 (fresh.ts, #1493).
 */
export async function keepVoice(kv: Kv, tenant: string, c: VoiceCount): Promise<void> {
  await withTenant(tenant, async () => {
    await kv.set(voiceKey(), JSON.stringify(c), BOT_GONE_MS);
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
 * minutes of counts are kept, and BUSY (`busy`) on the first at the event's `busy` limit
 * (live-marks.ts; none without one); null with none. `busyUntil`: when that mark ends unless a
 * new count holds it.
 */
export function voiceView(
  rooms: readonly VoiceRoom[],
  history: readonly RoomsCount[] = [],
  nowMs = 0,
  busy?: number | null,
): (Record<string, unknown> & { busyUntil?: number }) | null {
  if (rooms.length === 0) return null;
  const before = placesBefore(history, (c) => c.rooms, nowMs);
  const sorted = byCount(
    rooms,
    (r) => r.member_count,
    (r) => r.channel_id,
    before,
  ).slice(0, MAX_ROOMS);
  const ids = sorted.map((r) => ({ id: r.channel_id, now: r.member_count }));
  const mark = busyRoom(ids, history, nowMs, busy);
  const shown = sorted.map(({ channel_id, name, member_count }, i) => ({ name, member_count, ...(before === undefined ? {} : placeMove(i + 1, before.get(channel_id))), ...(mark?.id === channel_id ? { busy: true } : {}) })); // prettier-ignore
  return { rooms: shown, ...(mark?.until == null ? {} : { busyUntil: mark.until }) };
}

/**
 * The `voice_rooms` view-model at `nowMs`, read in the event's tenant context: the latest
 * `bot.voice.counted` while it may be drawn (15 minutes, fresh.ts), else the bot's module read
 * (after a restart, before the first minute's count, or once the counts stopped). `changesAt`:
 * when the kept count is no longer drawn, so the zone is built again and falls back then.
 * `keepMs`: how long the read's last answer is drawn while the bot does not answer (kept-read.ts);
 * `busy`: the event's BUSY limit (live-marks.ts), whose hold's end rebuilds the zone too.
 */
export async function readVoice(
  kv: Kv,
  sources: Sources,
  tenant: string,
  nowMs: number,
  keepMs?: number,
  busy?: number | null,
): Promise<{ view: Record<string, unknown> | null; changesAt: number | null }> {
  const raw = await kv.get(voiceKey());
  const counted = raw === null ? null : (JSON.parse(raw) as VoiceCount);
  const until = counted === null ? 0 : counted.at + BOT_GONE_MS;
  if (counted !== null && nowMs <= until) return marked(voiceView(counted.rooms, await roomsHistory(kv, nowMs), nowMs, busy), until + 1); // prettier-ignore
  const { answer, fresh, kept, retryAt } = await keptRead<BotVoice>(
    kv,
    voiceReadKey(),
    () => sources.botVoice(tenant),
    () => true,
    nowMs,
    keepMs,
  );
  const rooms = answer?.available === true ? (roomsOf(answer.channels) ?? []) : [];
  if (fresh && answer !== null) await keepRooms(kv, nowMs, rooms);
  const changesAt = keptChangesAt(kept, answer !== null, nowMs, BOT_REREAD_MS, retryAt, keepMs);
  return marked(voiceView(rooms, await roomsHistory(kv, nowMs), nowMs, busy), changesAt);
}

/** The view without its mark's end, which goes to the zone's next change instead. */
function marked(
  found: ReturnType<typeof voiceView>,
  changesAt: number | null,
): { view: Record<string, unknown> | null; changesAt: number | null } {
  if (found === null) return { view: null, changesAt };
  const { busyUntil, ...view } = found;
  const ends = [changesAt, busyUntil].filter((t): t is number => t != null);
  return { view, changesAt: ends.length === 0 ? null : Math.min(...ends) };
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
    const nicks = Array.isArray(g.names) ? g.names.filter((n) => typeof n === "string" && n.trim() !== "").slice(0, MAX_NAMES) : []; // prettier-ignore
    const names = nicks.length === 0 ? {} : { names: nicks };
    // An absent trend, never an undefined one: the fingerprint and the player read the same JSON.
    return { game_id: g.game_id, ...id, name: g.name, players: g.player_count, ...names, ...(trend === undefined ? {} : { trend }), ...move }; // prettier-ignore
  });
  // How many games `others` holds (#1088): the player's "+N more games" counts them with the rows
  // it folds, as it cannot see them.
  const unlisted = named.length - shown.length;
  const rest = { players: others, ...(unlisted > 0 ? { game_count: unlisted } : {}) };
  return { available: true, games: listed, ...(others > 0 ? { others: rest } : {}) };
}

/** The `now_playing` view-model with no game naming its players: a zone with names off (#1494). */
export function withoutNames(view: Record<string, unknown>): Record<string, unknown> {
  if (!Array.isArray(view.games)) return view;
  const games = (view.games as Record<string, unknown>[]).map((g) => {
    const kept = { ...g };
    delete kept.names;
    return kept;
  });
  return { ...view, games };
}

/**
 * The `now_playing` view-model at `nowMs`, read in the event's tenant context: the bot's module
 * read, again after `bot.presence.counted` or once two minutes old, at most every 30 s; each read
 * kept 25 minutes for the arrows, none while the counts are late (no arrow is drawn then). Late
 * or not by the event's own presence count, whatever the zone draws: a zone of `hot_game` alone
 * shares this read with every Playing now (#1493). Once late, the last answer is drawn for 15
 * minutes from it; live or never heard, 5 minutes.
 */
export async function readNowPlaying(
  kv: Kv,
  sources: Sources,
  tenant: string,
  nowMs: number,
): Promise<{ view: Record<string, unknown> | null; changesAt: number | null }> {
  const botAsOf = await readBotCounted(kv, "presence");
  const late = botAsOf !== null && freshnessOf(botAsOf, nowMs) !== "live";
  const keepMs = late ? BOT_GONE_MS : ANSWER_KEEP_MS;
  const stale = (await kv.get(playingStaleKey())) !== null;
  const { answer, fresh, kept, retryAt } = await keptRead<BotPlaying>(
    kv,
    playingReadKey(),
    async () => {
      // The mark goes before the read: a count that lands meanwhile marks it again.
      if (stale) await kv.del(playingStaleKey());
      const read = await sources.botPlaying(tenant);
      // "Not available" (its client not ready, contracts/bot.md) is the gateway dropping, also in
      // the 2 minutes before the count is late: a bot that does not answer, never an answer that
      // empties one still drawn. Read under keptRead's claim, so what it sees is what is kept.
      return read?.available === false && (await availableKept(kv, nowMs, keepMs)) ? null : read;
    },
    (kept) => stale || nowMs - kept.read_at >= BOT_KEEP_MS,
    nowMs,
    keepMs,
  );
  const changesAt = keptChangesAt(kept, answer !== null, nowMs, BOT_KEEP_MS, retryAt, keepMs);
  if (answer === null || !answer.available) return { view: null, changesAt };
  if (fresh && !late) {
    const games = Object.fromEntries(answer.games.map((g) => [keyOf(g), g.player_count]));
    await kv.addExpiring(playingHistoryKey(), JSON.stringify({ at: nowMs, games }), nowMs + HISTORY_MS); // prettier-ignore
  }
  const history = (await kv.live(playingHistoryKey(), nowMs)).map((m) => JSON.parse(m) as PlayingCount); // prettier-ignore
  return { view: playingView(answer.games, history, nowMs, answer.others_players), changesAt };
}

/** Whether the kept answer is an available one still drawn at `nowMs`. */
async function availableKept(kv: Kv, nowMs: number, keepMs: number): Promise<boolean> {
  const raw = await kv.get(playingReadKey());
  const kept = raw === null ? null : (JSON.parse(raw) as Kept<BotPlaying>);
  return kept?.answer?.available === true && nowMs - kept.answered_at <= keepMs;
}
