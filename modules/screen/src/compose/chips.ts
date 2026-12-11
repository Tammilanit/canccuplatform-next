/**
 * The header's schedule chips (#1088; r2-style.md, Header: schedule chips; docs/design/widgets.md,
 * `clock`): timed items that matter now, beside the date and time on every screen, so a time is
 * always in the same place. For now food orders and the built-in `quiet_hours` kind (the lead's
 * answer 2; a per-kind agenda flag is a follow-up). A chip appears 30 minutes before its time and
 * leaves when its item is done; the clock's view carries every chip due, nearest first, and the
 * screen shows two at a time (player/src/header-chips.ts).
 */
import { shown } from "./food.js";
import type { FoodOrder } from "./food.js";
import type { AgendaItem } from "./widgets.js";

export interface Chip {
  kind: "food" | "quiet_hours";
  /** The pill's word, in the item's colour. */
  label: string;
  text: string;
  /** Its time or state: "closes 23:30", "here now". */
  time: string;
  /** What the screen drops first when the header is short of room. */
  detail: string | null;
  /** When it happens, for the order. */
  at: string;
}

/** A chip shows from this long before its time (r2-style.md). */
export const CHIP_LEAD_MS = 30 * 60_000;

interface Input {
  orders: readonly FoodOrder[];
  items: readonly AgendaItem[];
  nowMs: number;
  zoneKey: string;
  /** An instant as the screen's clock says it ("23:30"); null for none. */
  time: (iso: string | null) => string | null;
}

const ms = (iso: string): number => Date.parse(iso);

function foodChip(o: FoodOrder, i: Input): Chip | null {
  if (!shown(o, i.nowMs)) return null;
  const chip = (at: string, time: string, detail: string | null = o.pizzeria_name): Chip => ({
    kind: "food",
    label: "Food",
    text: `Pizza order ${String(o.seq)}`,
    time,
    detail,
    at,
  });
  const soon = (at: string | null): at is string => at !== null && ms(at) - i.nowMs <= CHIP_LEAD_MS;
  const now = new Date(i.nowMs).toISOString();
  switch (o.state) {
    case "open":
      return soon(o.closes_at) ? chip(o.closes_at, `closes ${String(i.time(o.closes_at))}`) : null;
    case "closed":
      return chip(o.closes_at ?? now, "being ordered");
    case "placed": {
      const at = o.estimate_at ?? o.placed_at ?? now;
      if (!soon(at)) return null;
      const late = o.estimate_at === null || ms(o.estimate_at) <= i.nowMs;
      return chip(at, late ? "on the way" : `arrives ≈ ${String(i.time(o.estimate_at))}`);
    }
    case "arrived":
      return chip(o.arrived_at ?? now, "here now", o.pickup ?? o.pizzeria_name);
    default:
      return null;
  }
}

function quietChip(x: AgendaItem, i: Input): Chip | null {
  if (x.kind !== "quiet_hours" || x.visibility !== "public" || x.status === "cancelled")
    return null;
  if (x.zone != null && x.zone !== i.zoneKey) return null;
  const start = ms(x.starts_at);
  const end = x.ends_at === null ? start : ms(x.ends_at);
  if (start - i.nowMs > CHIP_LEAD_MS || end <= i.nowMs) return null;
  const time =
    start > i.nowMs ? `from ${String(i.time(x.starts_at))}` : `until ${String(i.time(x.ends_at))}`;
  return {
    kind: "quiet_hours",
    label: "Quiet",
    text: x.title,
    time,
    detail: null,
    at: x.starts_at,
  };
}

/** Every chip due now, nearest first: what runs already, then the soonest. */
export function headerChips(i: Input): Chip[] {
  const all = [
    ...i.items.map((x) => quietChip(x, i)),
    ...i.orders.map((o) => foodChip(o, i)),
  ].filter((c): c is Chip => c !== null);
  return all.sort((a, b) => ms(a.at) - ms(b.at));
}
