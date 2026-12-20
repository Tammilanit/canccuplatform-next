/**
 * The global path's transaction (#1339): a ROLLBACK that fails on a broken connection must not
 * hide the fault that made it, or the deadlock retry never sees the 40P01 it checks for.
 */
import type pg from "pg";
import { expect, it } from "vitest";
import { poolDb } from "../src/db.js";

/** A pool whose connections answer everything but ROLLBACK, which fails as a dead socket does. */
function brokenRollbackPool(): pg.Pool {
  const client = {
    query: (sql: string) =>
      sql === "ROLLBACK"
        ? Promise.reject(new Error("Connection terminated"))
        : Promise.resolve({ rows: [], rowCount: 0 }),
    release: () => undefined,
  };
  return { connect: () => Promise.resolve(client) } as unknown as pg.Pool;
}

it("runs a deadlock's victim again even when its ROLLBACK fails, and throws its own fault", async () => {
  let attempts = 0;
  const deadlock = Object.assign(new Error("deadlock detected"), { code: "40P01" });
  const out = poolDb(brokenRollbackPool()).global(() => {
    attempts += 1;
    return Promise.reject(deadlock);
  });
  await expect(out).rejects.toBe(deadlock);
  expect(attempts).toBe(3);
});
