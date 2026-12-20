/**
 * A list's moves (contracts/screen.md, Trend arrows; #1030 D16–D20): a row's place now against
 * its place before. Top games measures before as its last place (the bot's ranks, #1108);
 * Playing now and Voice rooms as the 10 minutes before the last 10, the same windows as the count arrows, so a
 * move holds at least 60 s and none shows under 20 minutes of counts.
 */
import { TREND_HOLD_MS, TREND_WINDOW_MS } from "./stats.js";

export type Move = { move: "up" | "down" | "flat"; moved?: number } | { tag: "new" };

/** `before` undefined: the row was not on the list. */
export function placeMove(place: number, before: number | undefined): Move {
  if (before === undefined) return { tag: "new" };
  const moved = before - place;
  if (moved === 0) return { move: "flat" };
  return moved > 0 ? { move: "up", moved } : { move: "down", moved: -moved };
}

/**
 * Busiest first; rows with equal counts keep the order `placesBefore` gave them, then go by key, so
 * a tie is never a move: two rooms that come level read flat, not ▲1/▼1 (#1386).
 */
export function byCount<T>(
  rows: readonly T[],
  count: (row: T) => number,
  key: (row: T) => string,
  before: ReadonlyMap<string, number> | undefined,
): T[] {
  const place = (row: T) => before?.get(key(row)) ?? Infinity;
  return [...rows].sort((a, b) => count(b) - count(a) || place(a) - place(b) || (key(a) < key(b) ? -1 : 1)); // prettier-ignore
}

/**
 * Every key's place, busiest first, by its average over the 10 minutes before the last 10; a key
 * with no one then has no place. Undefined under 20 minutes of counts.
 */
export function placesBefore<T extends { at: number }>(
  counts: readonly T[],
  keys: (c: T) => Record<string, number>,
  nowMs: number,
): Map<string, number> | undefined {
  const at = Math.floor(nowMs / TREND_HOLD_MS) * TREND_HOLD_MS;
  const seen = counts.filter((c) => c.at <= at);
  if (seen.length === 0 || seen.every((c) => c.at > at - 2 * TREND_WINDOW_MS)) return;
  const before = seen.filter((c) => c.at <= at - TREND_WINDOW_MS && c.at > at - 2 * TREND_WINDOW_MS); // prettier-ignore
  if (before.length === 0) return;
  const sums = new Map<string, number>();
  for (const c of before)
    for (const [key, n] of Object.entries(keys(c))) sums.set(key, (sums.get(key) ?? 0) + n);
  const ranked = [...sums].filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)); // prettier-ignore
  return new Map(ranked.map(([key], i) => [key, i + 1]));
}
