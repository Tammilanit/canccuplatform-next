/**
 * Each feed's lag for Screen's /health (#1493, O4; contracts/screen.md, Health): the zone builds
 * note, per feed and event, since when the feed is late (the bot's last count, fresh.ts; the
 * tournament's or the games module's last answer), and the health check says by feed how many
 * events and by how long the longest. Per container, as every check is: each builds its own
 * zones. Never which events, as /health is read without a session. Always `ok`: a late feed is
 * the feed's trouble, and Screen still draws (late numbers dimmed, a stopped read kept); admin
 * reads `degraded` as Screens itself slow (modules/admin, alert_facts.py).
 */
import type { CheckResult } from "@lanstage/kit";
import type { Kept } from "./kept-read.js";

export type Feed = "bot" | "tournament" | "games";
export const FEEDS: readonly Feed[] = ["bot", "tournament", "games"];
/** A late feed no build has noted for this long is forgotten: no zone draws it any more. */
const FORGET_MS = 60 * 60_000;

export class FeedLag {
  private readonly late = new Map<string, { feed: Feed; since: number; noted: number }>();

  constructor(private readonly now: () => number = Date.now) {}

  /** A build's word on `feed` at `tenant`: late since `since`, or on time (`null`). */
  note(feed: Feed, tenant: string, since: number | null): void {
    const key = `${feed}\u0000${tenant}`;
    if (since === null) this.late.delete(key);
    else this.late.set(key, { feed, since, noted: this.now() });
  }

  /** Since when `feed` is late at `tenant`, as this container's builds last found it; null: on time. */
  since(feed: Feed, tenant: string): number | null {
    const l = this.late.get(`${feed}\u0000${tenant}`);
    return l === undefined || this.now() - l.noted > FORGET_MS ? null : l.since;
  }

  check(feed: Feed): CheckResult {
    const now = this.now();
    for (const [key, l] of this.late) if (now - l.noted > FORGET_MS) this.late.delete(key);
    const sinces = [...this.late.values()].filter((l) => l.feed === feed).map((l) => l.since);
    if (sinces.length === 0) return { status: "ok" };
    const longest = `${String(Math.max(0, Math.floor((now - Math.min(...sinces)) / 60_000)))} min`;
    const detail =
      sinces.length === 1
        ? `late at 1 event by ${longest}`
        : `late at ${String(sinces.length)} events, the longest by ${longest}`;
    return { status: "ok", detail };
  }
}

/** The container's own, which its builds note and its /health reads. */
export const feedLag = new FeedLag();

/** A kept read's lag (kept-read.ts): since its last answer, while its last read went unanswered. */
export function lateSince(kept: Kept<unknown> | null): number | null {
  if (kept === null || kept.read_at <= kept.answered_at) return null;
  return kept.answered_at > 0 ? kept.answered_at : kept.read_at;
}
