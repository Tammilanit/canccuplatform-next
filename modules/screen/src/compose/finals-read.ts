/**
 * The bot's Finals read for the screens (`GET /internal/bot/finals`; contracts/finals.md, The
 * internal read; #1730). Every zone's build wants it, for the tag beside the clock, so each
 * container keeps the last answer per event and reads again only once a `bot.finals.*` event was
 * heard since (finalsMoved, from the hub) or the answer is half a minute old: the bot's read is
 * its own stored view, but a zone refresh of every zone must not cost a read each. A read that
 * fails keeps the last answer a minute, so one slow answer does not drop the tag; the bot itself
 * answers `null` once the app has been silent for 10 minutes.
 */
import type { FinalsRead } from "./finals.js";

const REREAD_MS = 30_000;
export const FINALS_KEEP_MS = 60_000;
/** Events whose answer is kept; past it the oldest goes first. */
const MAX_KEPT = 256;

const moved = new Map<string, number>();

/** A `bot.finals.*` event of `tenant`: the next build reads Finals again. */
export function finalsMoved(tenant: string, at: number = Date.now()): void {
  moved.delete(tenant);
  if (moved.size >= MAX_KEPT) moved.delete(moved.keys().next().value as string);
  moved.set(tenant, at);
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** The read's shape as far as finals.ts reads it: anything else is no answer, never an error. */
export function finalsOf(body: unknown): FinalsRead | null | undefined {
  if (!isObject(body) || !("finals" in body)) return undefined;
  const f = body.finals;
  if (f === null) return null;
  if (!isObject(f) || !isObject(f.season) || !Array.isArray(f.teams) || !Array.isArray(f.rounds)) return undefined; // prettier-ignore
  const s = f.season;
  const counts = typeof s.capacity === "number" && typeof s.signed_up === "number";
  if (typeof s.state !== "string" || typeof s.name !== "string" || !counts) return undefined;
  const rounds = f.rounds.every((r) => isObject(r) && typeof r.round === "number" && Array.isArray(r.matches)); // prettier-ignore
  return rounds ? (f as unknown as FinalsRead) : undefined;
}

interface Kept {
  answer: FinalsRead | null;
  at: number;
}

/** `get` reads a path as a module and answers its body, or null for every failure. */
export function finalsRead(
  get: (path: string) => Promise<unknown>,
  clock: () => number = Date.now,
): (tenantId: string) => Promise<FinalsRead | null> {
  const kept = new Map<string, Kept>();
  const failedSince = new Map<string, number>();
  const reading = new Map<string, { at: number; answer: Promise<FinalsRead | null> }>();
  const read = async (tenantId: string, began: number): Promise<FinalsRead | null> => {
    const answer = finalsOf(await get(`/internal/bot/finals?tenant_id=${encodeURIComponent(tenantId)}`)); // prettier-ignore
    const now = clock();
    if (answer !== undefined) {
      kept.delete(tenantId);
      if (kept.size >= MAX_KEPT) kept.delete(kept.keys().next().value as string);
      kept.set(tenantId, { answer, at: began });
      failedSince.delete(tenantId);
      return answer;
    }
    if (!failedSince.has(tenantId)) {
      if (failedSince.size >= MAX_KEPT) failedSince.delete(failedSince.keys().next().value as string); // prettier-ignore
      failedSince.set(tenantId, now);
    }
    const last = kept.get(tenantId);
    return last !== undefined && now - (failedSince.get(tenantId) ?? now) <= FINALS_KEEP_MS ? last.answer : null; // prettier-ignore
  };
  return (tenantId) => {
    const now = clock();
    const last = kept.get(tenantId);
    const fresh = last !== undefined && now - last.at < REREAD_MS && (moved.get(tenantId) ?? -Infinity) < last.at; // prettier-ignore
    if (fresh) return Promise.resolve(last.answer);
    // Zones built at once share one read, but never one that began before the news.
    const running = reading.get(tenantId);
    if (running !== undefined && (moved.get(tenantId) ?? -Infinity) < running.at) return running.answer; // prettier-ignore
    const next = {
      at: now,
      answer: read(tenantId, now).finally(() => {
        if (reading.get(tenantId) === next) reading.delete(tenantId);
      }),
    };
    reading.set(tenantId, next);
    return next.answer;
  };
}
