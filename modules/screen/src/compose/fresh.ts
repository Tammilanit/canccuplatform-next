/**
 * Late numbers (#1493, E1; contracts/screen.md, Widgets, Late numbers): the bot's boxes say how
 * old their numbers are. Their age is the last minute count Screen heard of the feed they come
 * from (`bot.presence.counted` or `bot.voice.counted`), kept per event and feed, so a feed the
 * organiser turns off alone is late alone: the bot counts nothing while Discord is out
 * (contracts/bot.md, Counts), so a late count is the one honest sign of an outage, whatever its
 * reads still answer. Late, a box keeps its values, dimmed with "as of 19:40" and no
 * arrow; gone, it is empty, so the box gives its space away (waiting.ts) and the hall never
 * reads an error.
 */
import { tenantKey, withTenant } from "@lanstage/kit";
import type { Kv } from "../kv.js";
import { graphSettings } from "./activity.js";
import type { Props } from "./layouts.js";

/** The bot counts each minute: one missed, and the boxes dim. */
export const BOT_LATE_MS = 2 * 60_000;
export const BOT_GONE_MS = 15 * 60_000;
export type BotFeed = "presence" | "voice";
export const BOT_FEEDS: readonly BotFeed[] = ["presence", "voice"];
/** The boxes whose numbers are the bot's counts, by the feed whose minute dates them. */
const FEED_OF: ReadonlyMap<string, BotFeed> = new Map([
  ["stats", "presence"],
  ["now_playing", "presence"],
  ["activity_graph", "presence"],
  ["top_games", "presence"],
  ["voice_rooms", "voice"],
]);

/**
 * The feed whose minute dates a box, if any. A chat graph's messages are counted by the hour
 * (`bot.messages.counted`, contracts/bot.md, Counts), so no minute dates it and a late presence
 * count leaves it alone (#1514); the other graphs' online, voice and player-hours ride on the
 * presence minute.
 */
export function feedOf(type: string, props: Props = {}): BotFeed | undefined {
  if (type === "activity_graph" && graphSettings(props).metric === "messages") return undefined;
  return FEED_OF.get(type);
}

/** An entry's `stale_after_seconds`: the bot's boxes dim 2 minutes after the count dating them. */
export const staleAfterOf = (type: string, props: Props = {}): number | null =>
  feedOf(type, props) === undefined ? null : BOT_LATE_MS / 1000;
/** As long as Screen keeps the bot's counts (stats.ts): past it there is nothing to be late. */
const KEEP_MS = 24 * 3600_000;

export type Freshness = "live" | "late" | "gone";

const countedKey = (feed: BotFeed): string => tenantKey("screen", "bot", "counted", feed);

export function freshnessOf(asOfMs: number, nowMs: number): Freshness {
  const age = nowMs - asOfMs;
  return age <= BOT_LATE_MS ? "live" : age <= BOT_GONE_MS ? "late" : "gone";
}

/**
 * A count heard: the newest stays, so a container that hears an older one late never makes the
 * numbers look older than they are.
 */
export async function keepBotCount(
  kv: Kv,
  tenant: string,
  feed: BotFeed,
  atMs: number,
): Promise<void> {
  await withTenant(tenant, async () => {
    const kept = await readBotCounted(kv, feed);
    if (kept === null || atMs > kept) await kv.set(countedKey(feed), String(atMs), KEEP_MS);
  });
}

/** When the bot last counted `feed`, read in the event's tenant context; null: not in a day. */
export async function readBotCounted(kv: Kv, feed: BotFeed): Promise<number | null> {
  const raw = await kv.get(countedKey(feed));
  const ms = raw === null ? NaN : Number(raw);
  return Number.isFinite(ms) ? ms : null;
}

/** When the bot's boxes next change by the clock alone: they dim, or they leave. */
export function freshChangesAt(asOfMs: number, nowMs: number): number | null {
  const ahead = [asOfMs + BOT_LATE_MS + 1, asOfMs + BOT_GONE_MS + 1].filter((t) => t > nowMs);
  return ahead.length === 0 ? null : Math.min(...ahead);
}

/** A feed's numbers when they are late or gone; absent while live. */
export interface BotLate {
  as_of: number;
  state: "late" | "gone";
}
/** `ZoneFacts.botLate`: each feed whose numbers are late or gone. */
export type BotLates = Partial<Record<BotFeed, BotLate>>;

/**
 * The zone's fact for the bot's last count at `nowMs`: none while live or never heard, so the
 * version moves only when the boxes dim and when they leave (fingerprint.ts hashes the facts).
 */
export function botLateOf(asOfMs: number | null, nowMs: number): BotLate | undefined {
  if (asOfMs === null) return undefined;
  const state = freshnessOf(asOfMs, nowMs);
  return state === "live" ? undefined : { as_of: asOfMs, state };
}

const lateOf = (type: string, facts: { botLate?: BotLates }, props: Props): BotLate | undefined => {
  const feed = feedOf(type, props);
  return feed === undefined ? undefined : facts.botLate?.[feed];
};

/** Whether `type`'s box draws late numbers (`stale`). */
export const isLate = (type: string, facts: { botLate?: BotLates }, props: Props = {}): boolean =>
  lateOf(type, facts, props)?.state === "late";

const hhmm = (at: Date, timeZone: string): string =>
  new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone }).format(at); // prettier-ignore

/**
 * The arrows, places moved, tags (`new`, `rising`) and marks (BUSY and the rush, live-marks.ts;
 * Playing now's hot game, its flame and its rise, hot-game.ts), which say what changes now: a
 * late box says nothing of that.
 */
const ARROWS = new Set(["trend", "move", "moved", "tag", "busy", "rush", "hot", "rise_by"]);

function withoutArrows(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutArrows);
  if (value === null || typeof value !== "object") return value;
  const kept = Object.entries(value).filter(([k]) => !ARROWS.has(k) && !k.endsWith("_trend"));
  return Object.fromEntries(kept.map(([k, v]) => [k, withoutArrows(v)]));
}

/**
 * Right now's check-ins and their arrow are Notify's, not the bot's (#1493, the PO): late presence
 * neither dims them (the player draws them undimmed) nor takes them out of the box.
 */
const NOTIFY_FIELDS: Readonly<Record<string, readonly string[]>> = { stats: ["checked_in", "checked_in_trend"] }; // prettier-ignore

function notifyOf(type: string, found: Record<string, unknown>): Record<string, unknown> {
  const keys = (NOTIFY_FIELDS[type] ?? []).filter((k) => k in found);
  return Object.fromEntries(keys.map((k) => [k, found[k]]));
}

/**
 * A bot box's fields as the age of its numbers lets it draw them: live as they are; late without
 * arrows and with `as_of` and `as_of_text`; gone, none but Notify's check-ins, while there are
 * any (a zero is no content, widgets.ts). Every other type as it is.
 */
export function freshFields(
  type: string,
  found: Record<string, unknown> | null,
  facts: { timeZone: string; botLate?: BotLates },
  props: Props = {},
): Record<string, unknown> | null {
  const late = lateOf(type, facts, props);
  if (found === null || late === undefined) return found;
  const own = notifyOf(type, found);
  if (late.state === "gone") return typeof own.checked_in === "number" && own.checked_in > 0 ? own : null; // prettier-ignore
  const asOf = new Date(late.as_of);
  return {
    ...(withoutArrows(found) as Record<string, unknown>),
    ...own,
    as_of: asOf.toISOString(),
    as_of_text: `as of ${hhmm(asOf, facts.timeZone)}`,
  };
}

/** The zone's word on the bot's feeds at `nowMs`, read in the event's tenant context. */
export interface BotFresh {
  /** Each feed's last count, null when not asked or not heard in a day. */
  asOf: Record<BotFeed, number | null>;
  late: BotLates;
  /** When a feed's boxes next dim or leave. */
  changes: number[];
  /**
   * Since when the oldest late feed is late, of both feeds whatever the zone draws, so every build
   * of the event tells /health the same; null: on time; undefined: none heard.
   */
  lagSince: number | null | undefined;
}

/** How late each of `feeds`' numbers is: those the zone draws; `lagSince` of both feeds. */
export async function readBotFresh(
  kv: Kv,
  feeds: ReadonlySet<BotFeed>,
  nowMs: number,
): Promise<BotFresh> {
  const fresh: BotFresh = { asOf: { presence: null, voice: null }, late: {}, changes: [], lagSince: undefined }; // prettier-ignore
  for (const feed of BOT_FEEDS) {
    const asOf = await readBotCounted(kv, feed);
    if (asOf === null) continue;
    const late = botLateOf(asOf, nowMs);
    fresh.lagSince = late === undefined ? (fresh.lagSince ?? null) : Math.min(asOf, fresh.lagSince ?? asOf); // prettier-ignore
    if (!feeds.has(feed)) continue;
    fresh.asOf[feed] = asOf;
    if (late !== undefined) fresh.late[feed] = late;
    const at = freshChangesAt(asOf, nowMs);
    if (at !== null) fresh.changes.push(at);
  }
  return fresh;
}

/**
 * The feeds whose boxes `used` draws; presence too for a milestone, reached by its counts, and for
 * a hot game, whose names are Playing now's, kept while presence is late (widgets.ts, #1514).
 */
export function botFeedsOf(used: ReadonlySet<string>, marks: boolean): Set<BotFeed> {
  const feeds = new Set<BotFeed>(marks || used.has("hot_game") ? ["presence"] : []);
  for (const [type, feed] of FEED_OF) if (used.has(type)) feeds.add(feed);
  return feeds;
}
