/**
 * A living zone's shape over time (#1496; contracts/screen.md, The living layout): the pure step
 * from the stored row (shape-store.ts) and the rule's wish (living.ts) to the row to store and the
 * shape each orientation draws. A wish must hold for WANT_MS and the last change be the event's
 * minimum time (`shape_min_minutes`) old; the change then lands at T, the hero's first turn end
 * after every leaving box's (shape-hold.ts), so no turn is cut.
 */
import type { Shape } from "./layouts-living.js";

export const WANT_MS = 2 * 60_000;

export type Orientation = "landscape" | "portrait";

/**
 * A box held on one widget until the change lands: what it showed, not its index, since a pool
 * box's list is rebuilt from what is live at each compose (shape-hold.ts, heldAt).
 */
export interface Held {
  widget: string;
  template: string | null;
  embed: string | null;
  /** A hash of its view-model: the same content among widgets of its type. */
  view: string;
  /** Its place among the widgets of its type that play, when no view matches (new data). */
  nth: number;
}

export type Holds = Record<string, Held>;

export interface Pending {
  shape: Shape;
  /** When the change fell due. */
  due_at: number;
  at: Record<Orientation, number>;
  holds: Record<Orientation, Holds>;
}

export interface ShapeRow {
  shape: Shape;
  since: number;
  wanted: Shape;
  wanted_since: number;
  /** The last photo pop that took the screen over (decision 4): its key and when. */
  photo_key: string | null;
  photo_at: number | null;
  pending: Pending | null;
}

export type ChangePlan = (to: Shape) => Pick<Pending, "at" | "holds">;

export interface Step {
  row: ShapeRow;
  /** The shape each orientation draws now. */
  draw: Record<Orientation, Shape>;
  /** When something can next change: a wish's 2 minutes, the minimum time, a pending T. */
  changeAt: number | null;
}

const landed = (p: Pending, nowMs: number) => nowMs >= Math.min(p.at.landscape, p.at.portrait);

export function nextShape(
  stored: ShapeRow | null,
  wanted: Shape,
  nowMs: number,
  plan: ChangePlan,
  minMs: number,
  /** A takeover plays: a change not yet begun waits until it hands back. */
  showcase = false,
): Step {
  // No row yet (a new zone, a clone): the rule's shape at once, with no minimum time.
  let row: ShapeRow = stored ?? { shape: wanted, since: nowMs, wanted, wanted_since: nowMs, photo_key: null, photo_at: null, pending: null }; // prettier-ignore
  const p = row.pending;
  if (p !== null && nowMs >= Math.max(p.at.landscape, p.at.portrait)) {
    row = { ...row, shape: p.shape, since: Math.min(p.at.landscape, p.at.portrait), pending: null };
  } else if (p !== null && !landed(p, nowMs) && (wanted !== p.shape || showcase)) {
    row = { ...row, pending: null };
  }
  if (wanted !== row.wanted) row = { ...row, wanted, wanted_since: nowMs };
  const waits = row.wanted !== row.shape && row.pending === null;
  if (waits && !showcase && nowMs - row.wanted_since >= WANT_MS && nowMs - row.since >= minMs) {
    row = { ...row, pending: { shape: row.wanted, due_at: nowMs, ...plan(row.wanted) } };
  }
  const q = row.pending;
  const drawn = (o: Orientation): Shape => (q !== null && nowMs >= q.at[o] ? q.shape : row.shape);
  // A takeover holds back a change not yet begun, and its own end rebuilds the zone (a claim's
  // end, a pop's): no rebuild until then.
  const times =
    q !== null
      ? [q.at.landscape, q.at.portrait]
      : row.wanted !== row.shape && !showcase
        ? [row.wanted_since + WANT_MS, row.since + minMs]
        : [];
  const future = times.filter((t) => t > nowMs);
  return {
    row,
    draw: { landscape: drawn("landscape"), portrait: drawn("portrait") },
    changeAt: future.length === 0 ? (q === null && row.wanted !== row.shape && !showcase ? nowMs + 1000 : null) : Math.min(...future), // prettier-ignore
  };
}

/**
 * Whether a photo pop may take the screen over (decision 4): at most once per the minimum time;
 * the pop that took it keeps it while it plays. Returns the row to store.
 */
export function photoTakeover<R extends Pick<ShapeRow, "photo_key" | "photo_at">>(
  row: R,
  key: string,
  nowMs: number,
  minMs: number,
): { allowed: boolean; row: R } {
  if (row.photo_key === key) return { allowed: true, row };
  if (row.photo_at !== null && nowMs - row.photo_at < minMs) return { allowed: false, row };
  return { allowed: true, row: { ...row, photo_key: key, photo_at: nowMs } };
}
