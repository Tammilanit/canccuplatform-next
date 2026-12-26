/**
 * The run of show (#1088; contracts/screen.md, `agenda_now`; frames 10a and 10b): one box with two
 * pages, "Next" (the rows) and "Hours" (the coming hours' line, drawn by its own template, so its
 * fit and look are the line's). The pages turn on the zone's clock, Next 12 s and Hours 10 s, so
 * every screen of a zone turns together, also offline.
 */
import type { Layout, Region } from "./state.js";
import { pageMs } from "./times.js";
import { language, say } from "./words.js";
import type { ScreenKey } from "./words.js";

type Row = Record<string, unknown>;

/** Today's holds, at the event's page pace (times.ts). */
const NEXT_MS = 12_000;
const HOURS_MS = 10_000;

/**
 * A box smaller than the line's floor keeps Next: a third of the screen each way, the pool's own
 * floor for the coming hours (src/compose/pool.ts, 640 × 360 at 1920 × 1080).
 */
const roomy = (r: Region, layout: Layout | null | undefined): boolean =>
  layout != null &&
  r.area.columns * 3 >= layout.grid.columns &&
  r.area.rows * 3 >= layout.grid.rows;

/** The Hours page's view while it shows at `nowMs`, else null (Next shows). */
export function hoursPage(
  r: Region,
  view: Record<string, unknown>,
  layout: Layout | null | undefined,
  nowMs: number,
): Record<string, unknown> | null {
  const hours = view.hours;
  if (typeof hours !== "object" || hours === null || !roomy(r, layout)) return null;
  const [next, cycle] = [pageMs(NEXT_MS), pageMs(NEXT_MS + HOURS_MS)];
  const at = ((nowMs % cycle) + cycle) % cycle;
  return at < next ? null : (hours as Record<string, unknown>);
}

/** The parts of the view that only a box with both pages draws. */
const PAGED = new Set(["page", "pages", "hours", "heading"]);

/**
 * The view a box too small for the Hours page draws: Next alone, with no footer of pages it never
 * turns to, and the heading the box had before the run of show (#918): "Coming next" while
 * nothing runs now, none when a now row labels the rows itself. The footer and heading took the
 * room of the one row the Hero layout's rail holds, and cut it.
 */
export function nextOnly(
  r: Region,
  view: Record<string, unknown>,
  layout: Layout | null | undefined,
  nowMs = Date.now(),
  timeZone?: string,
): Record<string, unknown> {
  if (typeof view.hours !== "object" || view.hours === null) return view;
  // A box with both pages draws the short day after the next item's card (frame 10a): the items
  // that come after it, which the view already carries.
  if (roomy(r, layout))
    return Array.isArray(view.later)
      ? { ...view, day: dayHeadings(view.later as Row[], cardMs(view, nowMs), timeZone) }
      : view;
  const next = Object.fromEntries(Object.entries(view).filter(([key]) => !PAGED.has(key)));
  const items = Array.isArray(view.items) ? (view.items as { state?: unknown }[]) : [];
  return items.some((i) => i.state === "now")
    ? next
    : { ...next, heading: say("agenda.coming_next") };
}

/**
 * When the row drawn above the day starts, the next item's card (the last of `items`), else now:
 * a card already past midnight starts its day, which a heading under it would name again.
 */
function cardMs(view: Record<string, unknown>, nowMs: number): number {
  const items = Array.isArray(view.items) ? (view.items as Row[]) : [];
  const starts = items.map((r) => (typeof r.starts_at === "string" ? Date.parse(r.starts_at) : NaN)); // prettier-ignore
  return starts.filter((ms) => !Number.isNaN(ms)).at(-1) ?? nowMs;
}

/** The calendar day of `ms` in the zone, and its weekday's name in the screen's language. */
function dayOf(ms: number, timeZone?: string): { date: string; name: string } {
  const format = (options: Intl.DateTimeFormatOptions, locale = "en-GB") => {
    try {
      return new Intl.DateTimeFormat(locale, { ...options, timeZone }).format(ms);
    } catch {
      return new Intl.DateTimeFormat(locale, options).format(ms);
    }
  };
  return { date: format({ dateStyle: "short" }), name: format({ weekday: "long" }, language()) };
}

/**
 * The rows with the first of each day after `fromMs`'s carrying its weekday (`day_heading`), as
 * frames r2-10c and 01c head the items past midnight with "SATURDAY": the times alone ran on
 * with no day.
 */
export function dayHeadings(rows: readonly Row[], fromMs: number, timeZone?: string): Row[] {
  let day = dayOf(fromMs, timeZone).date;
  return rows.map((row) => {
    const at = typeof row.starts_at === "string" ? Date.parse(row.starts_at) : NaN;
    if (Number.isNaN(at)) return row;
    const { date, name } = dayOf(at, timeZone);
    if (date === day) return row;
    day = date;
    return { ...row, day_heading: name };
  });
}

const LABELS = new Set(["now", "next", "delayed", "cancelled"]);

/**
 * The rows' label, `state_text`, in the screen's language where the view has none (a handed
 * state's rows, a state from before #1606): the template draws it, never the raw state.
 */
export function withStateText(view: Record<string, unknown>): Record<string, unknown> {
  const said = (row: Row) =>
    row.state_text === undefined && typeof row.state === "string" && LABELS.has(row.state)
      ? { ...row, state_text: say(`agenda.state.${row.state}` as ScreenKey) }
      : row;
  const out = { ...view };
  for (const key of ["items", "later"])
    if (Array.isArray(view[key])) out[key] = (view[key] as Row[]).map(said);
  return out;
}
