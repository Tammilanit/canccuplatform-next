/**
 * The `photo` widget's wall (contracts/screen.md, Photos; design guideline v8, change 6): five
 * tiles from the lead on, a new lead every `photo_seconds`, and a new photo popping in large for
 * its pop slot. A pure function of the photos, the widget's props and the time, so every container
 * and every screen of a zone agree and no read has to write down that a photo has popped.
 */
import type { Props } from "./layouts.js";
import { shuffled } from "./seeded.js";
import { DEFAULT_TIMES } from "./times.js";

/**
 * A new photo's pop slot, the same for the whole event: its Screens setting `photo_pop_seconds`
 * (#1184, decision 7: at least 30–60 s, 45 by default; it was 10 s), read in as `popMs`.
 */
export const POP_MS = DEFAULT_TIMES.photo_pop_seconds * 1000;
/** A photo is new, and pops, only this long after it arrived (sheet 13: "in the last 2 minutes"). */
const NEW_MS = 120_000;
const TILES = 5;
const ORDERS = ["newest", "oldest", "shuffle"] as const;
export type PhotoOrder = (typeof ORDERS)[number];

export interface WallSettings {
  seconds: number;
  order: PhotoOrder;
  popNew: boolean;
}

export const WALL_DEFAULTS: WallSettings = { seconds: 8, order: "newest", popNew: true };

/** The widget's props; one out of range or unknown falls back to its default, never breaks the wall. */
export function wallSettings(props: Props): WallSettings {
  const s = props.photo_seconds;
  const order = ORDERS.find((o) => o === props.order);
  return {
    seconds: typeof s === "number" && Number.isInteger(s) && s >= 5 && s <= 60 ? s : 8,
    order: order ?? WALL_DEFAULTS.order,
    popNew: typeof props.pop_new === "boolean" ? props.pop_new : WALL_DEFAULTS.popNew,
  };
}

/** One key per distinct wall, so entries with equal settings share one view-model. */
export const wallKey = (s: WallSettings): string =>
  `${String(s.seconds)}:${s.order}:${s.popNew ? "pop" : "still"}`;

export interface PhotoRow {
  id: string;
  url: string;
  caption: string | null;
  author_name: string | null;
  posted_at: string;
  /** Epoch milliseconds the photo was added. */
  created_at: number;
}

type Arrival = Pick<PhotoRow, "id" | "created_at">;

const byArrival = (a: Arrival, b: Arrival): number =>
  a.created_at - b.created_at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/**
 * When each photo's pop slot ends: one slot from its arrival, or from the end of the one before,
 * in the order they came, and only for a photo whose slot ends while it is new, so a burst never
 * chains on. The photo list's `featured`, every `pop_new` zone and the Director's queue jump (its
 * `featured_until`, on the server and the screen) read the same slots.
 */
export function popUntil(photos: readonly Arrival[], popMs = POP_MS): Map<string, number> {
  const until = new Map<string, number>();
  let end = -Infinity;
  for (const p of [...photos].sort(byArrival)) {
    const slotEnd = Math.max(p.created_at, end) + popMs;
    if (slotEnd > p.created_at + NEW_MS) continue;
    end = slotEnd;
    until.set(p.id, end);
  }
  return until;
}

const tileOf = (p: PhotoRow): Record<string, unknown> => ({
  url: p.url,
  caption: p.caption,
  author_name: p.author_name,
  posted_at: p.posted_at,
});

/** The wall's order this round; a shuffle draws a new one each round, alike on every screen. */
function orderOf(photos: readonly PhotoRow[], s: WallSettings, seed: string, slot: number) {
  const oldest = [...photos].sort(byArrival);
  if (s.order === "oldest") return oldest;
  if (s.order === "newest") return oldest.reverse();
  const round = Math.floor(slot / oldest.length);
  return shuffled(oldest, `${seed}:photo:${String(round)}`);
}

/**
 * The wall at `nowMs` and when it next changes; null without photos. `seed` is the zone's key, so
 * a shuffled wall is the same on all of the zone's screens.
 */
export function photoWall(
  photos: readonly PhotoRow[],
  s: WallSettings,
  seed: string,
  nowMs: number,
  popMs = POP_MS,
): { view: Record<string, unknown>; changesAt: number | null } | null {
  if (photos.length === 0) return null;
  const slotMs = s.seconds * 1000;
  const slot = Math.floor(nowMs / slotMs);
  const order = orderOf(photos, s, seed, slot);
  const changes: number[] = order.length > 1 ? [(slot + 1) * slotMs] : [];
  let lead = slot % order.length;
  let featured: number | null = null;
  if (s.popNew) {
    for (const [id, end] of popUntil(photos, popMs)) {
      if (nowMs >= end - popMs && nowMs < end) {
        lead = order.findIndex((p) => p.id === id);
        featured = end;
      }
      if (end > nowMs) changes.push(nowMs < end - popMs ? end - popMs : end);
    }
  }
  const tiles = Array.from(
    { length: Math.min(TILES, order.length) },
    (_, i) => order[(lead + i) % order.length] as PhotoRow,
  );
  const first = tiles[0] as PhotoRow;
  return {
    view: {
      ...tileOf(first),
      featured: featured !== null,
      // The pop slot's end: the Director gives the photo the hero until then (director.ts).
      featured_until: featured === null ? null : new Date(featured).toISOString(),
      // Its start, so the screen's turn indicator fills over the event's slot (director.ts).
      featured_since: featured === null ? null : new Date(featured - popMs).toISOString(),
      tiles: tiles.map(tileOf),
    },
    changesAt: changes.length === 0 ? null : Math.min(...changes),
  };
}

/**
 * The `photo_pop` widget (#919, widgets.md): the photo in its pop slot over whatever its box plays,
 * a slideshow say, with the slot's end as `until` (the queue jump, director.ts); null between
 * slots, so the photo simply joins the wall. The same slots as the wall's pop, zone or no zone, as
 * the photo list's `featured` reads them. `changesAt`: the next slot's start, or this one's end.
 */
export function photoPop(
  photos: readonly PhotoRow[],
  nowMs: number,
  popMs = POP_MS,
): { view: Record<string, unknown> | null; changesAt: number | null } {
  let view: Record<string, unknown> | null = null;
  const changes: number[] = [];
  for (const [id, end] of popUntil(photos, popMs)) {
    if (end <= nowMs) continue;
    const start = end - popMs;
    changes.push(nowMs < start ? start : end);
    const shown = photos.find((p) => p.id === id);
    if (nowMs >= start && shown !== undefined)
      view = { ...tileOf(shown), since: new Date(start).toISOString(), until: new Date(end).toISOString() }; // prettier-ignore
  }
  return { view, changesAt: changes.length === 0 ? null : Math.min(...changes) };
}
