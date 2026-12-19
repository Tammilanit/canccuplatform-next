// The test run's row (#1041): one run at a time per event, one driver per tick, pause and resume.
import { withTenant } from "@lanstage/kit";
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { poolDb } from "../src/db.js";
import {
  type TestRun,
  activeRun,
  insertRun,
  lockDrivenRun,
  logLine,
  pauseRun,
  resumeRun,
  saveRun,
} from "../src/test-run/store.js";
import { Refused } from "../src/test-cleanup/run.js";
import { DATABASE_URL, T0, TRUNCATE, at, freshDatabase } from "./helpers.js";

let pool: pg.Pool;
const db = () => poolDb(pool);
const inDemo = <T>(fn: () => Promise<T>) => withTenant("demo", fn);

export const RUN: TestRun = {
  id: "abc123",
  tournament_id: "tt_1",
  scenario: "S1",
  phase: null,
  crew: "sim",
  me: null,
  speed: "fast",
  state: "running",
  t0: T0,
  paused_at: null,
  step: 0,
  step_fails: 0,
  next_requested: false,
  error: null,
  seen: [],
  people: { sims: [], crew: "crew-session", me: null },
  memo: {},
  log: [],
};

describe.skipIf(!DATABASE_URL)("the test run's row", () => {
  beforeAll(async () => {
    pool = await freshDatabase();
  });
  afterAll(async () => {
    await pool.end();
  });
  beforeEach(async () => {
    await pool.query(TRUNCATE);
  });

  test("one run at a time until it is cleaned", async () => {
    await inDemo(() => db().tenant((c) => insertRun(c, RUN, T0)));
    for (const state of ["running", "paused", "done", "cleaning"] as const) {
      await inDemo(() => db().tenant((c) => saveRun(c, RUN.id, { state })));
      await expect(
        inDemo(() => db().tenant((c) => insertRun(c, { ...RUN, id: "xyz789" }, T0))),
      ).rejects.toThrow(Refused);
    }
    await inDemo(() => db().tenant((c) => saveRun(c, RUN.id, { state: "cleaned" })));
    await inDemo(() => db().tenant((c) => insertRun(c, { ...RUN, id: "xyz789" }, T0)));
    expect((await inDemo(() => db().tenant((c) => activeRun(c))))?.id).toBe("xyz789");
    // Another event's run is its own.
    await withTenant("two", () => db().tenant((c) => insertRun(c, RUN, T0)));
  });

  test("two drivers at once: one takes the run, the other skips it", async () => {
    await inDemo(() => db().tenant((c) => insertRun(c, RUN, T0)));
    let release: () => void = () => undefined;
    const held = new Promise<void>((r) => (release = r));
    const first = inDemo(() =>
      db().tenant(async (c) => {
        const run = await lockDrivenRun(c);
        await held;
        return run?.id;
      }),
    );
    await new Promise((r) => setTimeout(r, 100));
    const second = await inDemo(() => db().tenant((c) => lockDrivenRun(c)));
    release();
    expect(await first).toBe(RUN.id);
    expect(second).toBeNull();
  });

  test("a paused run is taken to hold its sessions; resume moves its clock by the pause", async () => {
    await inDemo(() => db().tenant((c) => insertRun(c, RUN, T0)));
    await inDemo(() => db().tenant((c) => pauseRun(c, at(10))));
    const taken = await inDemo(() => db().tenant((c) => lockDrivenRun(c)));
    expect(taken?.state).toBe("paused");
    const resumed = await inDemo(() => db().tenant((c) => resumeRun(c, at(17))));
    expect(resumed.state).toBe("running");
    expect(resumed.t0.getTime()).toBe(at(7).getTime());
    // The driver moves the sessions by the same pause (hold.ts).
    expect(resumed.memo.resumed_ms).toBe(7 * 60_000);
  });

  test("the log keeps the last 50 lines", async () => {
    await inDemo(() => db().tenant((c) => insertRun(c, RUN, T0)));
    for (let i = 0; i < 55; i++)
      await inDemo(() => db().tenant((c) => logLine(c, RUN.id, `line ${i}`, T0)));
    const run = await inDemo(() => db().tenant((c) => activeRun(c)));
    expect(run?.log).toHaveLength(50);
    expect(run?.log.at(-1)).toContain("line 54");
  });
});
