/**
 * The header's schedule chips (#1088; r2-style.md, Header: schedule chips; docs/design/widgets.md,
 * `clock`): timed items that matter now, beside the date and time on every screen, so a time is
 * always in the same place. For now food orders and the built-in `quiet_hours` kind (the lead's
 * answer 2; a per-kind agenda flag is a follow-up). A chip appears the event's `chip_lead_minutes`
 * (30 by default, times.ts) before its time and
 * leaves when its item is done; the clock's view carries every chip due, nearest first, and the
 * screen shows two at a time (player/src/header-chips.ts).
 */
import { HERE_FOR_MS, PLACED_FOR_MS, shown } from "./food.js";
import type { FoodOrder } from "./food.js";
import { DEFAULT_TIMES } from "./times.js";
import type { AgendaItem } from "./widgets.js";
import { words } from "./words.js";
import type { Say } from "./words.js";
import type { FinalsTag } from "./finals-view.js";

export interface Chip {
  kind: "food" | "quiet_hours" | "finals";
  /** The pill's word, in the item's colour. */
  label: string;
  text: string;
  /** Its time or state: "closes 23:30", "here now". */
  time: string;
  /** What the screen drops first when the header is short of room. */
  detail: string | null;
  /** When it happens, for the order. */
  at: string;
  /** Words that take turns in the one chip (Finals' sign-up, #1730); absent: none. */
  turns?: { text: string; short?: string }[];
}

/** A chip shows from this long before its time (r2-style.md) unless the event sets its own. */
export const CHIP_LEAD_MS = DEFAULT_TIMES.chip_lead_minutes * 60_000;

interface Input {
  orders: readonly FoodOrder[];
  items: readonly AgendaItem[];
  nowMs: number;
  zoneKey: string;
  /** An instant as the screen's clock says it ("23:30"); null for none. */
  time: (iso: string | null) => string | null;
  /** The event's lead; absent: CHIP_LEAD_MS. */
  leadMs?: number;
  /** The event's words; absent: English. */
  say?: Say;
  /** Finals' tag (finals-view.ts), after every timed chip: it has no time of its own. */
  finals?: FinalsTag | null;
}

const ms = (iso: string): number => Date.parse(iso);

function foodChip(o: FoodOrder, i: Input): Chip | null {
  if (!shown(o, i.nowMs)) return null;
  const say = i.say ?? words();
  const chip = (at: string, time: string, detail: string | null = o.pizzeria_name): Chip => ({
    kind: "food",
    label: say("chips.food.label"),
    text: say("chips.food.text", { seq: o.seq }),
    time,
    detail,
    at,
  });
  const soon = (at: string | null): at is string =>
    at !== null && ms(at) - i.nowMs <= (i.leadMs ?? CHIP_LEAD_MS);
  const now = new Date(i.nowMs).toISOString();
  switch (o.state) {
    case "open":
      return soon(o.closes_at)
        ? chip(o.closes_at, say("chips.food.closes", { time: String(i.time(o.closes_at)) }))
        : null;
    case "closed":
      return chip(o.closes_at ?? now, say("chips.food.closed"));
    case "placed": {
      const at = o.estimate_at ?? o.placed_at ?? now;
      if (!soon(at)) return null;
      const late = o.estimate_at === null || ms(o.estimate_at) <= i.nowMs;
      const arrives = () => say("chips.food.arrives", { time: String(i.time(o.estimate_at)) });
      return chip(at, late ? say("chips.food.on_the_way") : arrives());
    }
    case "arrived":
      return chip(o.arrived_at ?? now, say("chips.food.here"), o.pickup ?? o.pizzeria_name);
    default:
      return null;
  }
}

/** A `quiet_hours` item this zone's header may show. */
const quietFor = (x: AgendaItem, zoneKey: string): boolean =>
  x.kind === "quiet_hours" &&
  x.visibility === "public" &&
  x.status !== "cancelled" &&
  (x.zone == null || x.zone === zoneKey);

function quietChip(x: AgendaItem, i: Input): Chip | null {
  if (!quietFor(x, i.zoneKey)) return null;
  const start = ms(x.starts_at);
  const end = x.ends_at === null ? start : ms(x.ends_at);
  if (start - i.nowMs > (i.leadMs ?? CHIP_LEAD_MS) || end <= i.nowMs) return null;
  const say = i.say ?? words();
  const time =
    start > i.nowMs
      ? say("chips.quiet.from", { time: String(i.time(x.starts_at)) })
      : say("chips.quiet.until", { time: String(i.time(x.ends_at)) });
  return {
    kind: "quiet_hours",
    label: say("chips.quiet.label"),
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
  const sorted = all.sort((a, b) => ms(a.at) - ms(b.at));
  const f = i.finals;
  if (f == null) return sorted;
  // Food and quiet hours keep their places before it; two at a time, it takes its turn (#1730).
  // No time of its own: `at` stays empty, so the zone's version moves only with its words.
  const turns = f.turns === null ? {} : { turns: f.turns };
  return [...sorted, { kind: "finals", label: f.label, text: f.text, time: "", detail: null, at: "", ...turns }]; // prettier-ignore
}

/**
 * The next instant a chip appears, changes its words or leaves by the clock alone, so a zone with
 * a clock to draw it is rebuilt then (state.ts, `changes`; #1122): its fingerprint holds no time,
 * and nothing else moves.
 */
export function chipsChangeAt(
  orders: readonly FoodOrder[],
  items: readonly AgendaItem[],
  nowMs: number,
  zoneKey: string,
  leadMs = CHIP_LEAD_MS,
): number | null {
  const at = (iso: string | null): number | null => (iso === null ? null : ms(iso));
  const lead = (iso: string | null): number | null => (iso === null ? null : ms(iso) - leadMs); // prettier-ignore
  const plus = (iso: string | null, by: number): number | null => (iso === null ? null : ms(iso) + by); // prettier-ignore
  const times = [
    ...orders.flatMap((o) => {
      if (o.state === "open") return [lead(o.closes_at)];
      if (o.state === "placed")
        return [lead(o.estimate_at), at(o.estimate_at), plus(o.placed_at, PLACED_FOR_MS)];
      if (o.state === "arrived") return [plus(o.arrived_at, HERE_FOR_MS)];
      return [];
    }),
    ...items
      .filter((x) => quietFor(x, zoneKey))
      .flatMap((x) => [lead(x.starts_at), at(x.starts_at), at(x.ends_at)]),
  ].filter((t): t is number => t !== null && t > nowMs);
  return times.length === 0 ? null : Math.min(...times);
}
