/**
 * The day "Today in numbers" names (contracts/screen.md, Widgets: `today_numbers`). Erasable
 * TypeScript with no imports, as graph.ts: the Demo stack's fixtures import this file as it is
 * (test/stack/director.mjs), so a shot names the day the server would (#985).
 */

/**
 * Until this hour of the morning the night still belongs to the evening before: a LAN night's
 * wind-down runs past midnight, and "Saturday, so far" at 01:00 would name a day just begun.
 */
const EVENING_ENDS_MS = 6 * 3600_000;

/** The weekday at `nowMs` in the event's `timeZone`, the evening's until 06:00. */
export function dayTextOf(nowMs: number, timeZone: string): string {
  const day = new Intl.DateTimeFormat("en-GB", { weekday: "long", timeZone });
  return day.format(nowMs - EVENING_ENDS_MS);
}
