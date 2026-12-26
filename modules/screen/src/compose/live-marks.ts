/**
 * The marks that make the numbers feel alive (#1497; the step 12 plan's L6 B, O7, D15;
 * contracts/screen.md, Live marks): BUSY on the busiest voice room with `busy_mark_people` or
 * more in it, and "+12 in 10 min" on Right now when `rush_mark_people` or more came online
 * within `rush_mark_minutes`. Plain words, never the old display's VOICE or SPIKE. HOT stays the
 * games module's surge (hot-game.ts). At most one mark in a box: one room of Voice rooms, the
 * one rush of Right now.
 *
 * A mark holds MARK_HOLD_MS past the last count that met its limit: the bot counts each minute,
 * so a count that dips under the limit and comes back never flickers it off, and a mark seen
 * once stays long enough to read. A late box drops it with its arrows (fresh.ts).
 */
import { BOT_LATE_MS } from "./fresh.js";
import type { PresenceCount } from "./stats.js";
import { words } from "./words.js";

/** Three minutes: two missed counts and a little jitter, more than the arrows' 60 s. */
export const MARK_HOLD_MS = 3 * 60_000;

/** The limits, or null for a mark the event switched off. */
export interface LiveMarks {
  busy: number | null;
  rush: { people: number; minutes: number } | null;
}

/** Each limit's range and default (the legacy display's: O7); admin's declaration repeats them. */
const LIMITS = {
  busy_mark_people: { min: 2, max: 100, fallback: 5 },
  rush_mark_people: { min: 2, max: 500, fallback: 5 },
  rush_mark_minutes: { min: 2, max: 30, fallback: 10 },
} as const;

type Get = (key: string, fallback: number | boolean) => unknown;

/** A whole number in its range, else the default: a bad stored value never breaks a screen. */
function limitOf(get: Get, key: keyof typeof LIMITS): number {
  const { min, max, fallback } = LIMITS[key];
  const v = get(key, fallback);
  return typeof v === "number" && Number.isInteger(v) && v >= min && v <= max ? v : fallback;
}

/** The event's marks from its Screens settings. */
export function marksOf(get: Get): LiveMarks {
  const on = (key: string) => get(key, true) !== false;
  return {
    busy: on("busy_mark") ? limitOf(get, "busy_mark_people") : null,
    rush: on("rush_mark")
      ? { people: limitOf(get, "rush_mark_people"), minutes: limitOf(get, "rush_mark_minutes") }
      : null,
  };
}

export const DEFAULT_MARKS: Readonly<LiveMarks> = marksOf((_key, fallback) => fallback);

/** One count of the voice rooms: members by channel id (bot-live.ts keeps 25 minutes of them). */
interface RoomsCount {
  at: number;
  rooms: Record<string, number>;
}

/**
 * The first of `ids` (in the box's order, busiest first) at the limit now or in a count within
 * the hold, and when its mark ends unless a new count holds it; null for none.
 */
export function busyRoom(
  ids: readonly { id: string; now: number }[],
  history: readonly RoomsCount[],
  nowMs: number,
  people: number | null | undefined,
): { id: string; until: number | null } | null {
  if (people == null) return null;
  const held = history.filter((c) => c.at <= nowMs && c.at > nowMs - MARK_HOLD_MS);
  for (const { id, now } of ids) {
    const met = held.filter((c) => (c.rooms[id] ?? 0) >= people).map((c) => c.at);
    if (now >= people || met.length > 0) {
      return { id, until: met.length === 0 ? null : Math.max(...met) + MARK_HOLD_MS };
    }
  }
  return null;
}

/**
 * How many more are online at `counts[i]` than the fewest of the `windowMs` up to it. Only counts
 * in one unbroken run: across a gap the boxes went late (an outage: the bot counts nothing while
 * Discord is out, contracts/bot.md), so the people the reconnect finds online never read as a rush.
 */
function riseAt(counts: readonly PresenceCount[], i: number, windowMs: number): number {
  const c = counts[i] as PresenceCount;
  let low = c.online;
  for (let j = i - 1; j >= 0; j -= 1) {
    const p = counts[j] as PresenceCount;
    if ((counts[j + 1] as PresenceCount).at - p.at > BOT_LATE_MS || p.at < c.at - windowMs) break;
    low = Math.min(low, p.online);
  }
  return c.online - low;
}

/**
 * Right now's rush at `nowMs`: the biggest rise at the limit among the counts within the hold, as
 * "+12 in 10 min", and when it ends unless a new count holds it; null for none.
 */
export function rushOf(
  counts: readonly PresenceCount[],
  nowMs: number,
  rush: LiveMarks["rush"] | undefined,
): { view: { by: number; minutes: number; text: string }; until: number } | null {
  if (rush == null) return null;
  const sorted = counts.filter((c) => c.at <= nowMs).sort((a, b) => a.at - b.at);
  let by = 0;
  let last = -Infinity;
  sorted.forEach((c, i) => {
    if (c.at <= nowMs - MARK_HOLD_MS) return;
    const rise = riseAt(sorted, i, rush.minutes * 60_000);
    if (rise < rush.people) return;
    by = Math.max(by, rise);
    last = Math.max(last, c.at);
  });
  if (by === 0) return null;
  const view = { by, minutes: rush.minutes, text: words()("stats.rush", { by, minutes: rush.minutes }) }; // prettier-ignore
  return { view, until: last + MARK_HOLD_MS };
}
