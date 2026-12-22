/**
 * Late numbers (#1493, E1; contracts/screen.md, Widgets, Late numbers): the bot's boxes say how
 * old their numbers are. Their age is the bot's last minute count Screen heard
 * (`bot.presence.counted` or `bot.voice.counted`), kept per event: the bot counts nothing while
 * Discord is out (contracts/bot.md, Counts), so a late count is the one honest sign of an outage,
 * whatever its reads still answer. Late, a box keeps its values, dimmed with "as of 19:40" and no
 * arrow; gone, it is empty, so the box gives its space away (waiting.ts) and the hall never
 * reads an error.
 */
import { tenantKey, withTenant } from "@lanstage/kit";
import type { Kv } from "../kv.js";

/** The bot counts each minute: one missed, and the boxes dim. */
export const BOT_LATE_MS = 2 * 60_000;
export const BOT_GONE_MS = 15 * 60_000;
/** The boxes whose numbers are the bot's counts. */
export const BOT_TYPES: ReadonlySet<string> = new Set([
  "stats",
  "now_playing",
  "voice_rooms",
  "activity_graph",
  "top_games",
]);
/** As long as Screen keeps the bot's counts (stats.ts): past it there is nothing to be late. */
const KEEP_MS = 24 * 3600_000;

export type Freshness = "live" | "late" | "gone";

const countedKey = (): string => tenantKey("screen", "bot", "counted");

export function freshnessOf(asOfMs: number, nowMs: number): Freshness {
  const age = nowMs - asOfMs;
  return age <= BOT_LATE_MS ? "live" : age <= BOT_GONE_MS ? "late" : "gone";
}

/**
 * A count heard: the newest stays, so a container that hears an older one late never makes the
 * numbers look older than they are.
 */
export async function keepBotCount(kv: Kv, tenant: string, atMs: number): Promise<void> {
  await withTenant(tenant, async () => {
    const kept = await readBotCounted(kv);
    if (kept === null || atMs > kept) await kv.set(countedKey(), String(atMs), KEEP_MS);
  });
}

/** When the bot last counted, read in the event's tenant context; null: never in the last day. */
export async function readBotCounted(kv: Kv): Promise<number | null> {
  const raw = await kv.get(countedKey());
  const ms = raw === null ? NaN : Number(raw);
  return Number.isFinite(ms) ? ms : null;
}

/** When the bot's boxes next change by the clock alone: they dim, or they leave. */
export function freshChangesAt(asOfMs: number, nowMs: number): number | null {
  const ahead = [asOfMs + BOT_LATE_MS + 1, asOfMs + BOT_GONE_MS + 1].filter((t) => t > nowMs);
  return ahead.length === 0 ? null : Math.min(...ahead);
}

/** The bot's numbers when they are late or gone (`ZoneFacts.botLate`); absent while live. */
export interface BotLate {
  as_of: number;
  state: "late" | "gone";
}

/**
 * The zone's fact for the bot's last count at `nowMs`: none while live or never heard, so the
 * version moves only when the boxes dim and when they leave (fingerprint.ts hashes the facts).
 */
export function botLateOf(asOfMs: number | null, nowMs: number): BotLate | undefined {
  if (asOfMs === null) return undefined;
  const state = freshnessOf(asOfMs, nowMs);
  return state === "live" ? undefined : { as_of: asOfMs, state };
}

/** Whether `type`'s box draws late numbers (`stale`). */
export const isLate = (type: string, facts: { botLate?: BotLate }): boolean =>
  BOT_TYPES.has(type) && facts.botLate?.state === "late";

const hhmm = (at: Date, timeZone: string): string =>
  new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone }).format(at); // prettier-ignore

/** The arrows and places moved, which say what changes now: a late box says nothing of that. */
const ARROWS = new Set(["trend", "move", "moved"]);

function withoutArrows(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutArrows);
  if (value === null || typeof value !== "object") return value;
  const kept = Object.entries(value).filter(
    ([k, v]) => !ARROWS.has(k) && !k.endsWith("_trend") && !(k === "tag" && v === "rising"),
  );
  return Object.fromEntries(kept.map(([k, v]) => [k, withoutArrows(v)]));
}

/**
 * A bot box's fields as the age of its numbers lets it draw them: live as they are; late without
 * arrows and with `as_of` and `as_of_text`; gone, none. Every other type as it is.
 */
export function freshFields(
  type: string,
  found: Record<string, unknown> | null,
  facts: { timeZone: string; botLate?: BotLate },
): Record<string, unknown> | null {
  const late = facts.botLate;
  if (found === null || !BOT_TYPES.has(type) || late === undefined) return found;
  if (late.state === "gone") return null;
  const asOf = new Date(late.as_of);
  return {
    ...(withoutArrows(found) as Record<string, unknown>),
    as_of: asOf.toISOString(),
    as_of_text: `as of ${hhmm(asOf, facts.timeZone)}`,
  };
}
