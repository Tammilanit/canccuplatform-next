/**
 * The day "Today in numbers" names (contracts/screen.md, Widgets: `today_numbers`). Erasable
 * TypeScript with no imports, as graph.ts: the Demo stack's fixtures import this file as it is
 * (test/stack/director.mjs), so a shot names the day the server would (#985).
 */

/**
 * Until this hour of the morning the night still belongs to the evening before: a LAN night's
 * wind-down runs past midnight, and "Saturday, so far" at 01:00 would name a day just begun.
 */
const EVENING_ENDS_HOUR = 6;

/**
 * The weekday at `nowMs` in the event's `timeZone`, the evening's until 06:00 local time. The hour
 * is read on the local clock, not as `nowMs - 6 h`: on the nights clocks change, six real hours
 * after midnight are 05:00 or 07:00 (#1257).
 */
export function dayTextOf(nowMs: number, timeZone: string, lang = "en"): string {
  const day = new Intl.DateTimeFormat(lang === "fi" ? "fi-FI" : "en-GB", { weekday: "long", timeZone }); // prettier-ignore
  const hour = new Intl.DateTimeFormat("en-GB", { hour: "numeric", hourCycle: "h23", timeZone });
  // Before 06:00 local, twelve hours back is the evening before's afternoon, whatever the clocks do.
  const evening = Number(hour.format(nowMs)) < EVENING_ENDS_HOUR;
  return day.format(evening ? nowMs - 12 * 3600_000 : nowMs);
}
