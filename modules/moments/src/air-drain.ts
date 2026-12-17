/**
 * A moment's drain bar on one zone (contracts/screen.md, The drain bar and the effects): the rule
 * that asks for it (the pizza rule's "Pizza is here") cannot know when the zone shows it, so a
 * moment that waits (behind a tournament window, say) would open with its bar part or fully
 * drained. On air, the bar runs on the zone's own clock instead: it empties at the slot's end and
 * keeps the rule's span (#1257).
 */
import type { SlotRow } from "./air-store.js";

export function drainOnZone(
  content: Record<string, unknown>,
  s: Pick<SlotRow, "ends_at">,
  onAir: boolean,
): Record<string, unknown> {
  const drain = content.drain as { at?: unknown; end?: unknown } | null | undefined;
  if (!onAir || s.ends_at === null || typeof drain !== "object" || drain === null) return content;
  const span = Date.parse(String(drain.end)) - Date.parse(String(drain.at));
  if (!Number.isFinite(span)) return content;
  const at = s.ends_at.getTime();
  return { ...content, drain: { at: new Date(at).toISOString(), end: new Date(at + span).toISOString() } }; // prettier-ignore
}
