/**
 * The tournament's screen read (#948; contracts/tournament.md, The screens' read), with its last
 * good answer kept per event for a short time: the feed is a heavy read, and one read slower than
 * the sources' timeout must not drop the whole-stage phase back to the rotation mid-phase.
 */
import type { TourneyFeed } from "./tourney.js";

/** Three zone refreshes: past it a tournament that stays unreachable leaves the stage. */
export const TOURNEY_KEEP_MS = 30_000;
/** Events whose answer is kept; past it the oldest goes first. */
const MAX_KEPT = 256;

/** `get` reads a path as a module and answers its body, or null for every failure. */
export function tourneyRead(
  get: (path: string) => Promise<unknown>,
): (tenantId: string) => Promise<TourneyFeed | null> {
  const kept = new Map<string, { body: TourneyFeed; at: number }>();
  return async (tenantId) => {
    const body = await get(`/internal/tournament/screen?tenant_id=${encodeURIComponent(tenantId)}`);
    const now = Date.now();
    if (body !== null && typeof body === "object" && "phase" in body) {
      kept.delete(tenantId);
      if (kept.size >= MAX_KEPT) kept.delete(kept.keys().next().value as string);
      kept.set(tenantId, { body: body as TourneyFeed, at: now });
      return body as TourneyFeed;
    }
    const last = kept.get(tenantId);
    return last !== undefined && now - last.at <= TOURNEY_KEEP_MS ? last.body : null;
  };
}
