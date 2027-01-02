/**
 * The Finals champions on the whole screen (#1724; contracts/moments.md, Built-in rules): the
 * parts of the `finals_champion` rule that the news cards (rules-finals.ts) do not have. It is held
 * for the Finals tab's minutes, which a change re-times at once; it waits up to the class's
 * stale_after for a higher full screen (the event's own tournament's champion, the emergency), as
 * the queue makes every moment wait, and then only the small box has it; decided in quiet hours it
 * comes when they end, while the champions are less than 12 hours old.
 */
import type { SqlClient } from "@lanstage/kit";
import type { Engine } from "./engine.js";
import { saveSlot, slotsOf } from "./air-store.js";
import { saveMoment } from "./store.js";
import type { MomentRow } from "./store.js";

type Data = Record<string, unknown>;

export const CHAMPION_RULE = "finals_champion";
/** Decided in quiet hours: the whole screen after them only while the champions are this young. */
export const QUIET_KEEP_MS = 12 * 60 * 60_000;

const iso = (ms: number) => new Date(ms).toISOString();

/**
 * The bar of its whole hold (contracts/screen.md, The drain bar and the effects), full at the start
 * and empty at its end; each zone's override carries it on that zone's own clock (air-drain.ts).
 */
const drainOf = (ttl: number, now: Date) => {
  const at = now.getTime() + ttl * 1000;
  return { at: iso(at), end: iso(at + ttl * 1000) };
};

/**
 * The moment's content: the bar, and `wait_from`, from when it may wait for a higher full screen
 * (the news; after quiet hours, their end).
 */
export function championContent(content: Data, ttl: number, now: Date, waitFrom: string): Data {
  return { ...content, wait_from: waitFrom, drain: drainOf(ttl, now) };
}

/**
 * A change on the Finals tab while it runs takes effect at once: each zone's on-air time becomes
 * the new one (used up already: it ends at the zone's next pass), and its bar spans it.
 */
export async function retime(
  c: SqlClient,
  engine: Engine,
  m: MomentRow,
  ttl: number,
  now: Date,
): Promise<void> {
  if (m.ttl_seconds === ttl) return;
  for (const slot of await slotsOf(c, m.id)) {
    if (slot.budget_ms === null) continue;
    slot.budget_ms = ttl * 1000;
    await saveSlot(c, slot);
  }
  // A zone that joins later gets the new time too (the pass's budget is the moment's TTL).
  await c.query(`UPDATE moments SET ttl_seconds = $2 WHERE id = $1`, [m.id, ttl]);
  m.ttl_seconds = ttl;
  m.content = { ...m.content, drain: drainOf(ttl, now) };
  await saveMoment(c, m);
  await engine.show(c, m, null, "cleared", now);
}

/**
 * The zones where Screen never placed it within the class's stale_after of its wait's start: a
 * higher full screen kept it hidden (its clock paused, so the queue's own stale rule never ends
 * it), and the whole screen is then no longer news.
 */
export async function unseenZones(
  c: SqlClient,
  m: MomentRow,
  now: Date,
  staleMs: number,
): Promise<string[]> {
  const from = Date.parse(String(m.content.wait_from));
  const since = Number.isFinite(from) ? from : m.starts_at.getTime();
  if (now.getTime() - since < staleMs) return [];
  const { rows } = await c.query(
    `SELECT s.zone_key FROM moment_slots s WHERE s.moment_id = $1 AND NOT EXISTS (
       SELECT 1 FROM moment_placements p
       WHERE p.moment_id = s.moment_id AND p.zone_key = s.zone_key AND p.placed_once)`,
    [m.id],
  );
  return rows.map((r) => r.zone_key as string);
}
