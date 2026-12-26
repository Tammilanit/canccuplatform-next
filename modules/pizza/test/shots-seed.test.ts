/**
 * The control center's screenshot seed (scripts/demo-screenshots-control.sql, #1614) against the
 * scheduler: the seed's food orders get due steps on the next tick, so its undo must remove them
 * whether or not a tick planned the orders, also when a plan runs while the undo does, and none of
 * their steps may fall due during the pass (seconds; the shots must not close or announce them).
 */
import { readFileSync } from "node:fs";
import pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { Scheduler } from "../src/scheduler.js";
import { DATABASE_URL, TRUNCATE, freshDatabase, world } from "./helpers.js";
import type { World } from "./helpers.js";

const db = DATABASE_URL === undefined ? describe.skip : describe;

const FILE = readFileSync(
  new URL("../../../scripts/demo-screenshots-control.sql", import.meta.url),
  "utf8",
);

/** The half of the file psql runs: `\if :{?undo}` is the undo, `\else` the seed. */
function half(undo: boolean): string {
  const [, branches = ""] = FILE.split("\\if :{?undo}\n");
  const [undoPart = "", seedPart = ""] = branches.split("\\else\n");
  return undo ? undoPart : (seedPart.split("\\endif")[0] ?? "");
}

/**
 * The seed also writes other modules' tables; temporary ones of the same shape stand in for them
 * (pg_temp comes first in the search path).
 */
const STAND_INS = `
  CREATE TEMP TABLE devices (id text PRIMARY KEY, name text, current_tenant_id text,
    created_at timestamptz, revoked_at timestamptz);
  CREATE TEMP TABLE notify_check_ins (tenant_id text, id text, user_id text, purpose text,
    checked_in_at timestamptz, PRIMARY KEY (tenant_id, id));
  CREATE TEMP TABLE notify_subscriptions (tenant_id text, id text, token_hash text, endpoint text,
    keys_sealed text, created_at timestamptz, PRIMARY KEY (tenant_id, id));`;

db("the control center's screenshot seed", () => {
  let pool: pg.Pool;
  // One session, like psql's: the stand-ins live in it, and it reads as the event (RLS).
  let psql: pg.Client;
  let w: World;
  let scheduler: Scheduler;

  beforeAll(async () => {
    pool = await freshDatabase();
    psql = new pg.Client({ connectionString: DATABASE_URL });
    await psql.connect();
    await psql.query(STAND_INS);
    await psql.query(`SET lanstage.tenant = 'demo'`);
  });
  afterAll(async () => {
    await psql.end();
    await pool.end();
  });
  beforeEach(async () => {
    // A failed undo leaves the session in its aborted transaction, as psql's ON_ERROR_STOP does.
    await psql.query(`ROLLBACK`);
    await pool.query(TRUNCATE);
    await psql.query(`TRUNCATE devices, notify_check_ins, notify_subscriptions`);
    await pool.query(`INSERT INTO pizza_tenants (tenant_id) VALUES ('demo')`);
    w = await world(pool);
    w.setNow(new Date().toISOString());
    scheduler = new Scheduler(w.deps);
    await psql.query(half(false));
  });

  const count = async (table: string) => {
    const column = table === "pizza_orders" ? "id" : "order_id";
    const { rows } = await psql.query(
      `SELECT count(*)::int AS n FROM ${table} WHERE ${column} LIKE 'cc-o-%'`,
    );
    return (rows[0] as { n: number }).n;
  };

  it("undoes orders a tick has planned", async () => {
    await scheduler.tick();
    expect(await count("pizza_due")).toBeGreaterThan(0);

    await psql.query(half(true));

    expect(await count("pizza_due")).toBe(0);
    expect(await count("pizza_orders")).toBe(0);
  });

  it("waits for a plan that runs while it does, and removes what the plan wrote", async () => {
    const plan = await pool.connect();
    try {
      // What a tick's plan holds mid-way: its lock, and rows of the seeded orders not yet committed.
      await plan.query(`BEGIN`);
      await plan.query(`SELECT set_config('lanstage.tenant', 'demo', true)`);
      await plan.query(`SELECT pg_advisory_xact_lock(hashtext('demo:pizza-due'))`);
      await plan.query(
        `INSERT INTO pizza_due (order_id, step, due_at) VALUES ('cc-o-1', 'closing@x', now())`,
      );
      await plan.query(
        `INSERT INTO pizza_order_log (order_id, at, kind) VALUES ('cc-o-1', now(), 'last_call')`,
      );
      const { rows } = await psql.query(`SELECT pg_backend_pid() AS pid`);
      const pid = (rows[0] as { pid: number }).pid;
      const undo = psql.query(half(true)).then(
        () => null,
        (err: unknown) => err,
      );
      const waiting = async () => {
        const r = await pool.query(`SELECT wait_event_type FROM pg_stat_activity WHERE pid = $1`, [
          pid,
        ]);
        return (r.rows[0] as { wait_event_type: string | null } | undefined)?.wait_event_type;
      };
      await expect.poll(waiting, { timeout: 5000 }).toBe("Lock");
      await plan.query(`COMMIT`);

      expect(await undo).toBeNull();
      expect(await count("pizza_due")).toBe(0);
      expect(await count("pizza_order_log")).toBe(0);
      expect(await count("pizza_orders")).toBe(0);
    } finally {
      plan.release();
    }
  });

  // The plan lock, not the orders' row locks: without it a plan that begins after the undo has
  // locked the orders reads them (not yet deleted for it), waits on its FK check of pizza_due and
  // fails once the undo commits, and the tick logs that as a warning.
  it("makes a plan that begins after it skips, with no warning", async () => {
    const undo = half(true);
    expect(undo.trimEnd().endsWith("COMMIT;")).toBe(true);
    await psql.query(undo.trimEnd().slice(0, -"COMMIT;".length));
    const warn = vi.spyOn(w.deps.log, "warn");
    try {
      let settled = false;
      const tick = scheduler.tick().finally(() => {
        settled = true;
      });
      // Settled at once, or waiting on the undo's locks: either shows which way it went.
      const blocked = async () => {
        const r = await pool.query(
          `SELECT count(*)::int AS n FROM pg_stat_activity
           WHERE wait_event_type = 'Lock' AND datname = current_database()`,
        );
        return settled || (r.rows[0] as { n: number }).n > 0;
      };
      await expect.poll(blocked, { timeout: 10_000 }).toBe(true);
      expect(settled).toBe(true);
      await psql.query(`COMMIT`);
      await tick;

      expect(warn).not.toHaveBeenCalled();
      expect(await count("pizza_due")).toBe(0);
      expect(await count("pizza_orders")).toBe(0);
    } finally {
      await psql.query(`COMMIT`);
      warn.mockRestore();
    }
  });

  it("gives the seeded orders no step during the pass", async () => {
    const before = await psql.query(
      `SELECT id, state FROM pizza_orders WHERE id LIKE 'cc-o-%' ORDER BY id`,
    );
    for (const minutes of [0, 5]) {
      w.setNow(new Date(Date.now() + minutes * 60_000).toISOString());
      await scheduler.tick();
    }

    expect(w.events("demo")).toEqual([]);
    expect(await count("pizza_order_log")).toBe(0);
    const after = await psql.query(
      `SELECT id, state FROM pizza_orders WHERE id LIKE 'cc-o-%' ORDER BY id`,
    );
    expect(after.rows).toEqual(before.rows);
  });
});
