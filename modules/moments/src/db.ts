/** Postgres access: every piece of work runs in one transaction as the moments app role. */
import type pg from "pg";
import { requireTenant, tenantTransaction, trackTransactions } from "@lanstage/kit";
import type { OutboxDb, SqlClient } from "@lanstage/kit";

export const APP_ROLE = "lanstage_moments_app";
export const MIGRATIONS_DIR = new URL("../migrations/", import.meta.url).pathname;

export type Db = OutboxDb;

interface Committed {
  run: () => Promise<void>;
  dropped: (() => void) | undefined;
}

/**
 * Work outside Postgres that may happen only once its transaction commits, by transaction (each
 * run's client is a new wrapper): a rollback, or a savepoint's, never did it (#657).
 */
const committed = new WeakMap<SqlClient, Committed[]>();

/**
 * Runs `run` after `c`'s transaction commits, before the transaction's caller goes on; `run`
 * handles its own faults, since the commit has happened. `dropped` runs when a savepoint
 * (`isolated`) rolls it back.
 */
export function afterCommit(c: SqlClient, run: () => Promise<void>, dropped?: () => void): void {
  const list = committed.get(c) ?? [];
  list.push({ run, dropped });
  committed.set(c, list);
}

async function runCommitted(c: SqlClient): Promise<void> {
  for (const x of committed.get(c) ?? []) await x.run();
}

export function poolDb(pool: pg.Pool): Db {
  const run = async <T>(
    fn: (client: SqlClient) => Promise<T>,
    tenant: string | null,
  ): Promise<T> => {
    // pg's overloaded query() is wider than the kit's SqlClient, which needs only (text, values).
    const client = trackTransactions(
      (await pool.connect()) as unknown as SqlClient & { release(): void },
    );
    try {
      if (tenant !== null) {
        const out = await tenantTransaction(
          client,
          async (c) => {
            // The login role owns nothing and RLS binds only the app role: switch first.
            await c.query(`SET LOCAL ROLE ${APP_ROLE}`);
            return fn(c);
          },
          { tenant },
        );
        await runCommitted(client);
        return out;
      }
      await client.query("BEGIN");
      let out: T;
      try {
        await client.query(`SET LOCAL ROLE ${APP_ROLE}`);
        out = await fn(client);
        await client.query("COMMIT");
      } catch (err) {
        // As the kit's tenantTransaction: a failed ROLLBACK (a dead connection) must not hide
        // `err`, whose 40P01 the retry below checks for.
        await client.query("ROLLBACK").catch(() => undefined);
        throw err;
      }
      await runCommitted(client);
      return out;
    } finally {
      client.release();
    }
  };
  // Crew actions and the tick's passes take zones in `ZONE_ORDER` and then their moments; two
  // paths still cross (store.ts, `runningMoments`): the tick's sound pump, and an event that
  // renews a moment by key and then refreshes a bound source. Postgres ends one as a deadlock's
  // victim. Its transaction rolled back whole (its after-commit work never ran), so it runs again;
  // the other one has gone on by then. A crew end lost this way left a moment on air (#845).
  const retried = async <T>(fn: (c: SqlClient) => Promise<T>, tenant: string | null) => {
    for (let attempt = 1; ; attempt++) {
      try {
        return await run(fn, tenant);
      } catch (err) {
        if (attempt >= DEADLOCK_TRIES || (err as { code?: unknown }).code !== DEADLOCK) throw err;
      }
    }
  };
  return {
    tenant: (fn) => retried(fn, requireTenant()),
    global: (fn) => retried(fn, null),
  };
}

/** Postgres' `deadlock_detected`. */
const DEADLOCK = "40P01";
const DEADLOCK_TRIES = 3;

/**
 * `fn` in a savepoint of the open transaction: its fault rolls back its own writes only, and the
 * rest of that transaction (an event's whole tick) goes on. The fault goes to `failed`.
 */
export async function isolated(
  c: SqlClient,
  fn: () => Promise<void>,
  failed: (err: unknown) => void,
): Promise<void> {
  await c.query(`SAVEPOINT isolated`, []);
  const before = committed.get(c)?.length ?? 0;
  try {
    await fn();
  } catch (err) {
    await c.query(`ROLLBACK TO SAVEPOINT isolated`, []);
    for (const x of committed.get(c)?.splice(before) ?? []) x.dropped?.();
    failed(err);
  }
  await c.query(`RELEASE SAVEPOINT isolated`, []);
}
