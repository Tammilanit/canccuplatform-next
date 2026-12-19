/**
 * Approved footage on the screens (#951; D22's showing rules): while a session is scored, the hero
 * shows people's photos and clips with the session's scores over them. Pure apart from its read,
 * and the same on every screen, so nothing is written when a screen reads: each 30 s slot of the
 * clock shows the item the rules give it. A clip plays at most one slot, muted unless the crew
 * allowed low sound for it.
 */
import type { SqlClient } from "@lanstage/kit";
import { fileUrl } from "./footage.js";

/** One showing: also a clip's longest play (D22: "about 30 s at most"). */
export const SLOT_MS = 30_000;
/**
 * A slot of the live cycle's footage page (#1089, q7): the screen shows the slot's item once, on
 * the first turn of the page that fits in the slot, so the slot outlasts the longest cycle (65 s,
 * the screen player's holds, tourney-motion.ts) and the page's own 10 s hold.
 */
export const LIVE_SLOT_MS = 90_000;
/** The crew's "low sound": the screens play an allowed clip at this volume. */
export const LOW_VOLUME = 0.3;
const HOUR_MS = 3_600_000;
/** The evening the rotation draws from (as the show's stories, #950). */
const EVENING_MS = 12 * HOUR_MS;

export interface Showable {
  id: string;
  kind: "photo" | "clip";
  url: string;
  sound: boolean;
  pinned: boolean;
  /** When the crew pressed "Show now", ms. */
  push_at: number | null;
  /** Who sent it: the fairness key. */
  sender: string;
  name: string;
  tagged: string[];
  created_at: number;
}

/** Newest first, spread fairly: each sender's newest in turn, the newest sender first. */
export function fairOrder(items: Showable[]): Showable[] {
  const by = new Map<string, Showable[]>();
  for (const x of [...items].sort(
    (a, b) => b.created_at - a.created_at || a.id.localeCompare(b.id),
  ))
    by.set(x.sender, [...(by.get(x.sender) ?? []), x]);
  const queues = [...by.values()];
  const out: Showable[] = [];
  for (let round = 0; out.length < items.length; round++)
    for (const q of queues) {
      const x = q[round];
      if (x !== undefined) out.push(x);
    }
  return out;
}

/**
 * The item for the slot `now` falls in, and when that slot ends. A pinned item holds the screen;
 * one pushed within the slot goes first. Otherwise the fair order runs through a cycle long enough
 * that no item shows more than `perHour` times an hour; the cycle's other slots show none.
 */
export function footageNow(
  items: Showable[],
  now: number,
  perHour: number,
  /** Where a pushed or pinned item is looked for: any approved item, not just the pool in rotation. */
  overrides: Showable[] = items,
  slotMs = SLOT_MS,
): { item: Showable; since: number; until: number } | null {
  if (items.length === 0 && overrides.length === 0) return null;
  const slot = Math.floor(now / slotMs);
  const [since, until] = [slot * slotMs, (slot + 1) * slotMs];
  const pushed = overrides
    .filter((x) => x.push_at !== null && x.push_at > now - slotMs && x.push_at <= now)
    .sort((a, b) => (b.push_at ?? 0) - (a.push_at ?? 0))[0];
  if (pushed !== undefined) return { item: pushed, since, until };
  const pinned = overrides.find((x) => x.pinned);
  if (pinned !== undefined) return { item: pinned, since, until };
  const order = fairOrder(items);
  const cycle = Math.max(order.length, Math.ceil(HOUR_MS / (slotMs * Math.max(1, perHour))));
  const item = order[slot % cycle];
  return item === undefined ? null : { item, since, until };
}

/** The view the screens' read carries in the scoring phase (contracts/tournament.md). */
export function footageView(x: { item: Showable; since: number; until: number }) {
  return {
    id: x.item.id,
    kind: x.item.kind,
    url: x.item.url,
    muted: !x.item.sound,
    volume: x.item.sound ? LOW_VOLUME : 0,
    name: x.item.name,
    tagged: x.item.tagged,
    since: new Date(x.since).toISOString(),
    until: new Date(x.until).toISOString(),
  };
}

/**
 * The item a screen plays now, of the approved ones it may play: a file, and a clip only once the codec step is done
 * and could read it (`warn` may play black behind the scores, #1253); a link without a copy never. The session's own come before the evening's others.
 */
export async function footageFor(c: SqlClient, sessionId: string, now: Date, slotMs = SLOT_MS) {
  const { rows } = await c.query(
    `SELECT id, kind, sound, pinned, push_at, coalesce(user_id, discord_user_id, id) AS sender, name,
       tagged, created_at, session_id, (SELECT shows_per_hour FROM tournament_footage_settings) AS per_hour
     FROM tournament_footage
     WHERE state = 'approved' AND file IS NOT NULL AND kind IN ('photo', 'clip')
       AND codec = 'ok' AND created_at > $1
     ORDER BY created_at DESC LIMIT 200`,
    [new Date(now.getTime() - EVENING_MS)],
  );
  const all = rows as {
    id: string;
    kind: "photo" | "clip";
    sound: boolean;
    pinned: boolean;
    push_at: Date | null;
    sender: string;
    name: string;
    tagged: { name: string }[];
    created_at: Date;
    session_id: string | null;
    per_hour: number | null;
  }[];
  const items = (own: boolean | null) =>
    all
      .filter((r) => own === null || (r.session_id === sessionId) === own)
      .map((r) => ({
        id: r.id,
        kind: r.kind,
        url: fileUrl(r.id),
        sound: r.sound,
        pinned: r.pinned,
        push_at: r.push_at?.getTime() ?? null,
        sender: r.sender,
        name: r.name,
        tagged: r.tagged.map((t) => t.name),
        created_at: r.created_at.getTime(),
      }));
  const mine = items(true);
  const pool = mine.length > 0 ? mine : items(false);
  const shown = footageNow(pool, now.getTime(), all[0]?.per_hour ?? 3, items(null), slotMs);
  // Any approved item, in rotation, pinned or pushed: the live cycle keeps the page's turn.
  const rotates = all.length > 0;
  return {
    footage: shown === null ? null : footageView(shown),
    rotates,
    // While there is footage to show, the screens read again when the slot turns.
    next: rotates ? (Math.floor(now.getTime() / slotMs) + 1) * slotMs : null,
  };
}

/**
 * People's photos and clips on the screens: under the scores of the session being scored (#951),
 * as a page of the live cycle while it is played, or, with `session` "", the evening's spotlit
 * between sessions while no phase runs (#1089, q7).
 * Null: no footage now (another phase holds the screens).
 */
export async function footageOn(c: SqlClient, session: string | null, now: Date, slotMs = SLOT_MS) {
  return session === null ? null : footageFor(c, session, now, slotMs);
}
