/**
 * The tournament's screen read (#948; contracts/tournament.md, The screens' read), read only on
 * catch-up (#1493, O2 and E12): at a large event one read took about 190 ms (24 sessions of 64
 * players), and every build of every zone read it, so each bot minute and each tournament event
 * cost the tournament a read per zone. Now each container keeps the last answer per event and
 * reads again only once something may have moved it: a `tournament.*` event heard since the read
 * began (tourneyMoved, from the hub), the answer's own `changes_at`, or a minute; zones built at
 * once share one read. A read that fails keeps the last good answer for a short time: the feed is
 * a heavy read, and one read slower than the sources' timeout must not drop the whole-stage phase
 * back to the rotation mid-phase.
 */
import type { TourneyFeed } from "./tourney.js";
import { feedLag } from "./feed-lag.js";
import type { FeedLag } from "./feed-lag.js";

/** Three zone refreshes: past it a tournament that stays unreachable leaves the stage. */
export const TOURNEY_KEEP_MS = 30_000;
/** Read again at least this often, whatever else says so: a change that sent no event. */
const TOURNEY_REREAD_MS = 60_000;
/** Events whose answer is kept; past it the oldest goes first. */
const MAX_KEPT = 256;

/** When each event's tournament last told of a change, by tenant: every container hears it. */
const moved = new Map<string, number>();

/** A `tournament.*` event of `tenant`: the next build reads the tournament again. */
export function tourneyMoved(tenant: string, at: number = Date.now()): void {
  moved.delete(tenant);
  if (moved.size >= MAX_KEPT) moved.delete(moved.keys().next().value as string);
  moved.set(tenant, at);
}

interface Kept {
  body: TourneyFeed;
  /** When the read that answered it began: an event heard after it may be missing from it. */
  at: number;
}

const isFeed = (body: unknown): body is TourneyFeed =>
  body !== null && typeof body === "object" && "phase" in body;

function due(kept: Kept | undefined, tenant: string, now: number): boolean {
  if (kept === undefined || now - kept.at >= TOURNEY_REREAD_MS) return true;
  if ((moved.get(tenant) ?? -Infinity) >= kept.at) return true;
  const changes = kept.body.changes_at === null ? NaN : Date.parse(kept.body.changes_at);
  return Number.isFinite(changes) && now >= changes;
}

/**
 * `get` reads a path as a module and answers its body, or null for every failure. Each read tells
 * `lag` whether the feed is late at the event: since its last good answer, or this failure.
 */
export function tourneyRead(
  get: (path: string) => Promise<unknown>,
  lag: FeedLag = feedLag,
  clock: () => number = Date.now,
): (tenantId: string) => Promise<TourneyFeed | null> {
  const kept = new Map<string, Kept>();
  const reading = new Map<string, Promise<TourneyFeed | null>>();
  const read = async (tenantId: string): Promise<TourneyFeed | null> => {
    const began = clock();
    const body = await get(`/internal/tournament/screen?tenant_id=${encodeURIComponent(tenantId)}`);
    const now = clock();
    if (isFeed(body)) {
      kept.delete(tenantId);
      if (kept.size >= MAX_KEPT) kept.delete(kept.keys().next().value as string);
      kept.set(tenantId, { body, at: began });
      lag.note("tournament", tenantId, null);
      return body;
    }
    const last = kept.get(tenantId);
    lag.note("tournament", tenantId, last?.at ?? now);
    return last !== undefined && now - last.at <= TOURNEY_KEEP_MS ? last.body : null;
  };
  return async (tenantId) => {
    const last = kept.get(tenantId);
    if (!due(last, tenantId, clock()) && last !== undefined) return last.body;
    const running = reading.get(tenantId);
    if (running !== undefined) return running;
    const next = read(tenantId).finally(() => reading.delete(tenantId));
    reading.set(tenantId, next);
    return next;
  };
}
