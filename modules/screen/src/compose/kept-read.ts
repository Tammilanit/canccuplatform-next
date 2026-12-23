/**
 * A module's answer kept per event in Valkey and read again at most every 30 s, by one zone at a
 * time on every container (#857, #1328, #1369): the bot's counts (bot-live.ts), its player-hours
 * (top-games.ts) and the games module's reads (games-read.ts).
 */
import { randomUUID } from "node:crypto";
import type { Kv } from "../kv.js";

/** The bot is read at most this often per event, however many zones and containers build. */
export const BOT_REREAD_MS = 30_000;
/** How long a kept answer is drawn after its read by default; the bot's are drawn longer (fresh.ts). */
export const ANSWER_KEEP_MS = 5 * 60_000;
const KEPT_TTL_MS = 10 * 60_000;
/** A read's claim; one a container died holding frees itself then. */
const CLAIM_MS = 5_000;
/**
 * A read ends by this, answered or not, so its write lands while the claim holds: the 1.5 s read
 * timeout (sources.ts) is the socket's idle time, and a bot that trickles its answer would let a
 * waiting zone take the lapsed claim and read too, two history entries for one minute (#1328).
 */
const READ_DEADLINE_MS = 4_000;
/** A zone that lost the claim looks for the winner's answer this often, at most the claim's life. */
const WAIT_POLL_MS = 100;
/**
 * A zone that waited out the claim draws what it has, and is built again this soon after: by then
 * a zone that took the lapsed claim has written (#1413).
 */
const WAITED_OUT_RETRY_MS = 2 * CLAIM_MS;

export interface Kept<T> {
  answer: T | null;
  /** The last read, answered or not: the 30 s count from it. */
  read_at: number;
  /** The last read the bot answered: its answer is drawn for at most 5 minutes after. */
  answered_at: number;
}

/**
 * The bot's answer as kept for the event, read again when `due` says so but never sooner than
 * 30 s after the last read, answered or not. A failed read keeps what was read before, drawn at
 * most `keepMs` (5 minutes) past its own read, so a bot that stays unreachable leaves the box empty.
 * `fresh`: this call read the bot. `retryAt`: set when this call waited out another zone's claim
 * and drew what it had, the time to build again (for `keptChangesAt`).
 */
export async function keptRead<T>(
  kv: Kv,
  key: string,
  read: () => Promise<T | null>,
  due: (kept: Kept<T>) => boolean,
  nowMs: number,
  keepMs = ANSWER_KEEP_MS,
): Promise<{ answer: T | null; fresh: boolean; kept: Kept<T> | null; retryAt?: number }> {
  let seen = await kv.get(key);
  let kept = keptOf<T>(seen);
  if (kept !== null && (nowMs - kept.read_at < BOT_REREAD_MS || !due(kept)))
    return drawn(kept, false, nowMs, keepMs);
  // One claim (SET NX PX) per read, also the first: zones built at once, on one container or
  // several, would each read the bot and each add an entry to a trend's history (#1328, #1386).
  // The holder reads only if the kept answer is still the one it saw: a winner writes before it
  // lets go. The others wait for the winner's answer rather than draw the old one (#1369).
  const claim = `${key}:claim`;
  const token = randomUUID();
  // A kept answer dropped meanwhile (`gamesMoved`) is no winner's write: nothing is kept now.
  const moved = (now: string | null): boolean => {
    if (now !== null) return now !== seen;
    seen = kept = null;
    return false;
  };
  for (let waited = 0; ; waited += WAIT_POLL_MS) {
    if (await kv.setIfAbsent(claim, token, CLAIM_MS)) {
      try {
        const now = await kv.get(key);
        if (moved(now)) return drawn(keptOf<T>(now), false, nowMs, keepMs);
        const answer = await withDeadline(read());
        const next: Kept<T> =
          answer === null
            ? { answer: kept?.answer ?? null, read_at: nowMs, answered_at: kept?.answered_at ?? 0 }
            : { answer, read_at: nowMs, answered_at: nowMs };
        await kv.set(key, JSON.stringify(next), KEPT_TTL_MS);
        return drawn(next, true, nowMs, keepMs);
      } finally {
        // A read that threw lets go too, so a waiting zone reads instead of waiting it out.
        await kv.delIfEquals(claim, token);
      }
    }
    const now = await kv.get(key);
    if (moved(now)) return drawn(keptOf<T>(now), false, nowMs, keepMs);
    // A winner that never wrote (its container died): what is kept, and a build again soon.
    if (waited >= CLAIM_MS)
      return { ...drawn(kept, false, nowMs, keepMs), retryAt: nowMs + WAITED_OUT_RETRY_MS };
    await new Promise((resolve) => setTimeout(resolve, WAIT_POLL_MS));
  }
}

/** `read`'s answer, or null (a failed read) once `READ_DEADLINE_MS` passed. */
async function withDeadline<T>(read: Promise<T | null>): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => {
      resolve(null);
    }, READ_DEADLINE_MS);
  });
  try {
    return await Promise.race([read, late]);
  } finally {
    clearTimeout(timer);
  }
}

const keptOf = <T>(raw: string | null): Kept<T> | null =>
  raw === null ? null : (JSON.parse(raw) as Kept<T>);

/** What `keptRead` draws of `kept` at `nowMs`: nothing past `keepMs` after its last answer. */
function drawn<T>(kept: Kept<T> | null, read: boolean, nowMs: number, keepMs: number) {
  if (kept === null || nowMs - kept.answered_at > keepMs)
    return { answer: null, fresh: read, kept };
  return { answer: kept.answer, fresh: read && kept.answered_at === nowMs, kept };
}

/**
 * When a kept answer must be looked at again with no event to say so: its re-read (`rereadMs`
 * after the last read) or its drop (`keepMs` after the last answer), whichever comes first, or
 * `retryAt` (keptRead's) when sooner. Zones rebuild only on events and these times, so without it
 * a stopped feed or a down bot would leave the last answer drawn.
 */
export function keptChangesAt(
  kept: Kept<unknown> | null,
  drawn: boolean,
  nowMs: number,
  rereadMs: number,
  retryAt?: number,
  keepMs = ANSWER_KEEP_MS,
): number | null {
  const next = keptNext(kept, drawn, nowMs, rereadMs, keepMs);
  if (retryAt === undefined) return next;
  return next === null ? retryAt : Math.min(next, retryAt);
}

function keptNext(
  kept: Kept<unknown> | null,
  drawn: boolean,
  nowMs: number,
  rereadMs: number,
  keepMs: number,
): number | null {
  // Nothing drawn: nothing to re-read or drop; the next count or event builds the zone again.
  if (kept === null || !drawn) return null;
  const drop = kept.answered_at + keepMs + 1;
  const next = Math.min(kept.read_at + rereadMs, drop);
  return next > nowMs ? next : nowMs + BOT_REREAD_MS;
}
