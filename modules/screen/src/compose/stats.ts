/**
 * The `stats` widget's source (contracts/screen.md, Widgets, Trend arrows and Peaks): the bot's
 * presence counts, which Screen keeps for 24 hours in Valkey per event (counts only, no names, so
 * no presence data), and Notify's count of arrival check-ins, read again on
 * `notify.checkin.recorded` at most every 10 seconds.
 */
import { tenantKey, withTenant } from "@lanstage/kit";
import type { Kv } from "../kv.js";
import type { Hour } from "./graph.js";
import type { MessagesCount } from "./messages.js";
import type { CountSource } from "../push/store.js";
import type { Presence } from "./features.js";
import type { Sources } from "./sources.js";

const DAY_MS = 24 * 3600_000;
export const TREND_WINDOW_MS = 10 * 60_000;
export const TREND_HOLD_MS = 60_000;
/** A count older than this many intervals no longer says who is online now. */
const LIVE_INTERVALS = 3;
export const CHECKINS_REREAD_MS = 10_000;
/**
 * A kept check-in count older than this is read again at the next build: Notify also lowers its
 * count without an event (a member's `DELETE /api/notify/me`, retention).
 */
const CHECKINS_KEEP_MS = 5 * 60_000;

export interface PresenceCount {
  at: number;
  interval_seconds: number;
  members: number;
  online: number;
  in_voice: number;
}

const presenceKey = (): string => tenantKey("screen", "presence", "counts");
const checkinsKey = (): string => tenantKey("screen", "checkins", "arrival");
/** Every check-in count read, kept 25 minutes for its arrow (#1030), as the presence counts are. */
const arrivalsKey = (): string => tenantKey("screen", "checkins", "counts");
const ARRIVALS_MS = 25 * 60_000;
const staleKey = (): string => tenantKey("screen", "checkins", "arrival", "stale");

const count = (v: unknown): number | null =>
  typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : null;

/** A `bot.presence.counted` payload as a count, or null when it is not one. */
export function presenceOf(data: Record<string, unknown>): PresenceCount | null {
  const at = typeof data.counted_at === "string" ? Date.parse(data.counted_at) : NaN;
  const fields = [data.interval_seconds, data.members, data.online, data.in_voice].map(count);
  const [interval, members, online, inVoice] = fields;
  if (!Number.isFinite(at) || fields.some((f) => f === null)) return null;
  return {
    at,
    interval_seconds: interval as number,
    members: members as number,
    online: online as number,
    in_voice: inVoice as number,
  };
}

/**
 * Keep one count for 24 hours. Every container hears the event and writes the same member, so the
 * set holds it once.
 */
export async function keepPresence(kv: Kv, tenant: string, c: PresenceCount): Promise<void> {
  await withTenant(tenant, () => kv.addExpiring(presenceKey(), JSON.stringify(c), c.at + DAY_MS));
}

/** `notify.checkin.recorded` for `arrival`: the next build reads the count again. */
export async function checkinsMoved(kv: Kv, tenant: string): Promise<void> {
  await withTenant(tenant, () => kv.set(staleKey(), "1", DAY_MS));
}

type Trend = "up" | "down" | "flat";

/** Anything counted at a moment: the bot's presence counts, players per game, an hour's chat. */
interface Counted {
  at: number;
}

const average = <T extends Counted>(counts: readonly T[], pick: (c: T) => number): number =>
  counts.reduce((sum, c) => sum + pick(c), 0) / counts.length;

/**
 * The last 10 minutes against the 10 before (widgets.md): turning only on a change of 3 % and of
 * at least 2. Read on the whole minute, so an arrow holds at least 60 s; absent under 20 minutes.
 */
export function trendOf<T extends Counted>(
  counts: readonly T[],
  pick: (c: T) => number,
  nowMs: number,
): Trend | undefined {
  const at = Math.floor(nowMs / TREND_HOLD_MS) * TREND_HOLD_MS;
  const seen = counts.filter((c) => c.at <= at);
  if (seen.length === 0 || (seen[0] as T).at > at - 2 * TREND_WINDOW_MS) return;
  const recent = seen.filter((c) => c.at > at - TREND_WINDOW_MS);
  const before = seen.filter(
    (c) => c.at <= at - TREND_WINDOW_MS && c.at > at - 2 * TREND_WINDOW_MS,
  );
  if (recent.length === 0 || before.length === 0) return;
  const now = average(recent, pick);
  const was = average(before, pick);
  const change = now - was;
  if (Math.abs(change) < 2 || Math.abs(change) < was * 0.03) return "flat";
  return change > 0 ? "up" : "down";
}

/**
 * The highest count of the last 24 hours and when it was first reached; none while it was never
 * above 0, since "peak 0 · 19:35" names a moment nothing happened (#918).
 */
export function peakOf<T extends Counted>(
  counts: readonly T[],
  pick: (c: T) => number,
  timeZone: string,
): { count: number; at: string; time_text: string } | undefined {
  let best: T | undefined;
  for (const c of counts) if (best === undefined || pick(c) > pick(best)) best = c;
  if (best === undefined || pick(best) <= 0) return;
  const time_text = new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone,
  }).format(best.at);
  return { count: pick(best), at: new Date(best.at).toISOString(), time_text };
}

const HOUR_MS = 3600_000;

/** How far `timeZone`'s wall clock is ahead of UTC at `ms`, to the second. */
function offsetAt(parts: Intl.DateTimeFormat, ms: number): number {
  const p = Object.fromEntries(parts.formatToParts(ms).map((x) => [x.type, Number(x.value)]));
  const wall = Date.UTC(p.year ?? 0, (p.month ?? 1) - 1, p.day, p.hour, p.minute, p.second);
  return wall - (ms - (((ms % 1000) + 1000) % 1000));
}

/** The parts offsetAt reads of `timeZone`'s wall clock. */
function wallParts(timeZone: string): Intl.DateTimeFormat {
  return new Intl.DateTimeFormat("en-US", {
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
    hourCycle: "h23",
    timeZone,
  });
}

/** The start of the event's wall-clock hour that holds `ms`. */
function hourStartOf(parts: Intl.DateTimeFormat, ms: number): number {
  const offset = offsetAt(parts, ms);
  return Math.floor((ms + offset) / HOUR_MS) * HOUR_MS - offset;
}

/**
 * The last 24 hours by the event's hour, oldest first: each hour that holds counts, at its highest
 * (#918), so the day's peak is a bar's top and the scale always holds it, and the hour going on
 * grows as its counts come. By the wall clock's hour, not UTC's: in a zone a half or three
 * quarters of an hour off UTC, a UTC hour would start at :30 or :45 there. Each graph sizes its
 * bars against its own scale (graph.ts).
 */
export function hourlyOf<T extends Counted>(
  counts: readonly T[],
  pick: (c: T) => number,
  timeZone: string,
  nowMs: number,
  /** Each count is a whole hour already (chat): its bar is labelled by its own start, as its peak. */
  ownHours = false,
): Hour[] {
  const parts = wallParts(timeZone);
  const hours = new Map<number, number[]>();
  for (const c of counts) {
    if (c.at <= nowMs - DAY_MS || c.at > nowMs) continue;
    const start = ownHours ? c.at : hourStartOf(parts, c.at);
    hours.set(start, [...(hours.get(start) ?? []), pick(c)]);
  }
  const text = new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone,
  });
  return [...hours.entries()]
    .sort(([a], [b]) => a - b)
    .map(([start, values]) => ({
      time_text: text.format(start),
      value: Math.round(Math.max(...values)),
    }));
}

/** The latest count of the last 24 hours while it is live (no older than three intervals). */
function latest(counts: readonly PresenceCount[], nowMs: number): PresenceCount | undefined {
  let last: PresenceCount | undefined;
  for (const c of counts)
    if (c.at > nowMs - DAY_MS && (last === undefined || c.at > last.at)) last = c;
  const live =
    last !== undefined && nowMs - last.at <= LIVE_INTERVALS * last.interval_seconds * 1000;
  return live ? last : undefined;
}

/**
 * The view-model's fields from the kept counts and the check-ins; null with neither. The peaks
 * count from `sinceMs`, the bot's statistics reset (#917); the live counts and their trends say
 * what is happening now, so they read every kept count.
 */
export function statsView(
  counts: readonly PresenceCount[],
  checkedIn: number | null,
  timeZone: string,
  nowMs: number,
  sinceMs = -Infinity,
  /** The check-in counts kept for their arrow. */
  arrivals: readonly { at: number; count: number }[] = [],
): Record<string, unknown> | null {
  const sorted = counts.filter((c) => c.at > nowMs - DAY_MS).sort((a, b) => a.at - b.at);
  const last = latest(sorted, nowMs);
  const view: Record<string, unknown> = {};
  if (last !== undefined) {
    const fields = {
      members: (c: PresenceCount) => c.members,
      online: (c: PresenceCount) => c.online,
      in_voice: (c: PresenceCount) => c.in_voice,
    };
    for (const [name, pick] of Object.entries(fields)) {
      view[name] = pick(last);
      view[`${name}_trend`] = trendOf(sorted, pick, nowMs);
    }
    const counted = sorted.filter((c) => c.at >= sinceMs);
    view.online_peak = peakOf(counted, fields.online, timeZone);
    view.in_voice_peak = peakOf(counted, fields.in_voice, timeZone);
  }
  if (checkedIn !== null) {
    view.checked_in = checkedIn;
    const kept = [...arrivals].sort((a, b) => a.at - b.at);
    view.checked_in_trend = trendOf(kept, (c) => c.count, nowMs);
  }
  // An absent field, never an undefined one: the fingerprint and the player read the same JSON.
  const fields = Object.entries(view).filter(([, v]) => v !== undefined);
  return fields.length === 0 ? null : Object.fromEntries(fields);
}

interface Kept {
  count: number;
  read_at: number;
}

/**
 * Notify's count of arrival check-ins: read at the first build, again after a check-in, at most
 * every 10 seconds, and once the kept count is 5 minutes old; `retryAt` is when a waiting
 * re-read is due, for the zone's next build.
 */
async function checkedIn(
  kv: Kv,
  sources: Sources,
  tenant: string,
  nowMs: number,
): Promise<{ count: number | null; retryAt: number | null }> {
  const raw = await kv.get(checkinsKey());
  const kept = raw === null ? null : (JSON.parse(raw) as Kept);
  const stale = (await kv.get(staleKey())) !== null;
  const fresh = kept !== null && nowMs - kept.read_at < CHECKINS_KEEP_MS;
  if (kept !== null && fresh && !stale) return { count: kept.count, retryAt: null };
  if (kept !== null && nowMs - kept.read_at < CHECKINS_REREAD_MS) {
    return { count: kept.count, retryAt: kept.read_at + CHECKINS_REREAD_MS };
  }
  // The mark goes before the read, never after: a check-in that lands while Notify counts sets it
  // again, so the next build reads once more instead of keeping a count that misses it.
  if (stale) await kv.del(staleKey());
  const read = await sources.checkinCount(tenant, "arrival");
  if (read === null) {
    // A failed read keeps what was read before, and tries again at the next build.
    if (stale) await kv.set(staleKey(), "1", DAY_MS);
    return { count: kept?.count ?? null, retryAt: null };
  }
  await kv.set(checkinsKey(), JSON.stringify({ count: read, read_at: nowMs }), DAY_MS);
  await kv.addExpiring(arrivalsKey(), JSON.stringify({ at: nowMs, count: read }), nowMs + ARRIVALS_MS); // prettier-ignore
  return { count: read, retryAt: null };
}

/** The counts kept for the last 24 hours, read in the event's tenant context. */
export async function readCounts(kv: Kv, nowMs: number): Promise<PresenceCount[]> {
  const members = await kv.live(presenceKey(), nowMs);
  return members.flatMap((m) => {
    try {
      const c = JSON.parse(m) as Record<string, unknown>;
      const at = typeof c.at === "number" ? new Date(c.at).toISOString() : null;
      const kept = presenceOf({ ...c, counted_at: at });
      return kept === null ? [] : [kept];
    } catch {
      return [];
    }
  });
}

/**
 * The graphs' hours and the day's peaks (`ZoneFacts.presence`), from the kept counts and the kept
 * hours of chat. An hour of chat is one count, its total, so its bar is that total, labelled by
 * the hour's own start: the bot's hours start on UTC's hour, which in a zone a half or three
 * quarters of an hour off UTC is :30 or :45, and `messages_peak` names that same start.
 */
export function presenceFacts(
  counts: readonly PresenceCount[],
  timeZone: string,
  nowMs: number,
  chat: readonly MessagesCount[] = [],
): Presence {
  const online = (c: PresenceCount) => c.online;
  const inVoice = (c: PresenceCount) => c.in_voice;
  const messages = (c: MessagesCount) => c.messages;
  const kept = counts.filter((c) => c.at > nowMs - DAY_MS);
  const hours = chat.filter((c) => c.at > nowMs - DAY_MS);
  const peaks = {
    online_peak: peakOf(kept, online, timeZone),
    in_voice_peak: peakOf(kept, inVoice, timeZone),
    messages_peak: peakOf(hours, messages, timeZone),
  };
  return {
    online: hourlyOf(kept, online, timeZone, nowMs),
    in_voice: hourlyOf(kept, inVoice, timeZone, nowMs),
    messages: hourlyOf(hours, messages, timeZone, nowMs, true),
    // An absent field, never an undefined one: the fingerprint reads the same JSON.
    ...Object.fromEntries(Object.entries(peaks).filter(([, v]) => v !== undefined)),
  };
}

/**
 * When the graphs' hours next change with no new count, so a zone whose counts stopped is built
 * again then: the oldest kept count or hour of chat leaves the 24 hours (hourlyOf), or the newest
 * hour ends and its label may name it (graph.ts, graphOf; #1142). An hour of chat ends to the
 * minute, as graphOf compares `HH:MM`. Null when neither is ahead.
 */
export function presenceChangesAt(
  counts: readonly PresenceCount[],
  timeZone: string,
  nowMs: number,
  chat: readonly MessagesCount[] = [],
): number | null {
  const kept = (c: Counted) => c.at > nowMs - DAY_MS && c.at <= nowMs;
  const ats = counts.filter(kept).map((c) => c.at);
  const talk = chat.filter(kept).map((c) => c.at);
  const all = [...ats, ...talk];
  if (all.length === 0) return null;
  const changes = [Math.min(...all) + DAY_MS];
  if (ats.length > 0) changes.push(hourStartOf(wallParts(timeZone), Math.max(...ats)) + HOUR_MS);
  if (talk.length > 0) changes.push(Math.floor(Math.max(...talk) / 60_000) * 60_000 + HOUR_MS);
  const ahead = changes.filter((t) => t > nowMs);
  return ahead.length === 0 ? null : Math.min(...ahead);
}

/** The `stats` view-model at `nowMs`, read in the event's tenant context. */
export async function readStats(
  kv: Kv,
  sources: Sources,
  tenant: string,
  timeZone: string,
  nowMs: number,
  /** The counts when the caller has read them already. */
  counts?: readonly PresenceCount[],
  /** From when the peaks count: the bot's reset or its oldest kept count (countsFromMs). */
  sinceMs?: number,
): Promise<{ view: Record<string, unknown> | null; changesAt: number | null }> {
  const kept = counts ?? (await readCounts(kv, nowMs));
  const arrivals = await checkedIn(kv, sources, tenant, nowMs);
  const counted = (await kv.live(arrivalsKey(), nowMs)).map((m) => JSON.parse(m) as { at: number; count: number }); // prettier-ignore
  const changes = [liveUntil(kept, nowMs), arrivals.retryAt].filter((t) => t !== null);
  return {
    view: statsView(kept, arrivals.count, timeZone, nowMs, sinceMs, counted),
    changesAt: changes.length === 0 ? null : Math.min(...changes),
  };
}

/** The first instant the latest count is no longer live, so a stopped bot's numbers go then. */
function liveUntil(counts: readonly PresenceCount[], nowMs: number): number | null {
  const last = latest(counts, nowMs);
  return last === undefined ? null : last.at + LIVE_INTERVALS * last.interval_seconds * 1000 + 1;
}

/**
 * The counts the zone's widget types read: the graphs read the bot's presence and chat, `stats`
 * the presence and the check-ins, the voice rooms and now playing their own. "Today in numbers"
 * counts only at wind-down; the phase's change rebuilds the zone anyway.
 */
export function countsOf(used: ReadonlySet<string>): CountSource[] {
  // A milestone (#919) reads the online count too, so a mark is cheered at the count that reached it.
  const presence = ["stats", "activity_graph", "today_numbers", "milestone"].some((t) => used.has(t)); // prettier-ignore
  const reads: [boolean, CountSource][] = [
    [presence, "presence"],
    [used.has("stats"), "checkins"],
    [used.has("activity_graph"), "messages"],
    [used.has("voice_rooms"), "voice"],
    // A counted minute moves the hot game's players and bars too (hot-game.ts).
    [used.has("now_playing") || used.has("hot_game"), "playing"],
  ];
  return reads.filter(([read]) => read).map(([, source]) => source);
}
