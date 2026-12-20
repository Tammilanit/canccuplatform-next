/** What the race tests share: lock waits, many callers at once and the events they sent. */
import type pg from "pg";
import type { Event } from "@lanstage/kit";
import type { World } from "./helpers.js";

/**
 * Until another session waits on the holder's lock (bounded: a request that never blocks fails the
 * test). Polled outside the holder's transaction, which would keep its first pg_stat_activity
 * snapshot to the end.
 */
export async function waitForLockWaiter(pool: pg.Pool, holder: pg.PoolClient): Promise<void> {
  const pid = ((await holder.query("SELECT pg_backend_pid() AS pid")).rows[0] as { pid: number })
    .pid;
  for (let i = 0; i < 160; i++) {
    const { rows } = await pool.query(
      `SELECT count(*)::int AS n FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))`,
      [pid],
    );
    if ((rows[0] as { n: number }).n > 0) return;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error("no request waited on the order's row");
}

export const people = (n: number) => Array.from({ length: n }, (_, i) => `p${i}`);
export const statuses = (rs: { statusCode: number }[]) => rs.map((r) => r.statusCode).sort();

/**
 * The events once the outbox has sent what racing requests left in it (#907). A request answers
 * after its own flush, but that flush returns at once when another request's flush holds the sender
 * lock for its last, empty pass, and its committed event waits in the outbox for the next flush
 * (the module's timer): every racer, a loser too, flushes. Read only after all the calls answered.
 */
export async function sent(w: World): Promise<Event[]> {
  await w.deps.outbox.flush("demo");
  return w.events();
}
