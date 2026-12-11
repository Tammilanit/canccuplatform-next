/**
 * The run of show (#1088; contracts/screen.md, `agenda_now`; frames 10a and 10b): one box with two
 * pages, "Next" (the rows) and "Hours" (the coming hours' line, drawn by its own template, so its
 * fit and look are the line's). The pages turn on the zone's clock, Next 12 s and Hours 10 s, so
 * every screen of a zone turns together, also offline.
 */
import type { Layout, Region } from "./state.js";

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
  const at = ((nowMs % (NEXT_MS + HOURS_MS)) + NEXT_MS + HOURS_MS) % (NEXT_MS + HOURS_MS);
  return at < NEXT_MS ? null : (hours as Record<string, unknown>);
}
