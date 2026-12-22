// Adding a final locks every session of its tournament (lockSessionsOf, #1453), but only once its
// run is made in matches: the HTTP call (up to 5 s) never holds the other sessions' sign-ups,
// scoring and the privacy delete (#1471).
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { DATABASE_URL, TRUNCATE, at, createSession, freshDatabase, world } from "./helpers.js";
import type { World } from "./helpers.js";

let pool: pg.Pool;
let w: World;

describe.skipIf(!DATABASE_URL)("adding a final", () => {
  beforeAll(async () => {
    pool = await freshDatabase();
  });
  afterAll(async () => {
    await pool.end();
  });
  beforeEach(async () => {
    await pool.query(TRUNCATE);
    w = await world(pool);
  });

  test("holds no other session while matches makes its run", async () => {
    const other = await createSession(w);
    const create = w.matches.create.bind(w.matches);
    let free: boolean | null = null;
    w.matches.create = async (tenant, body, key) => {
      // Another connection takes the other session's lock the way a sign-up does, without waiting.
      const c = await pool.connect();
      try {
        await c.query(`BEGIN`);
        await c.query(`SELECT id FROM tournament_sessions WHERE id = $1 FOR UPDATE NOWAIT`, [other.id]); // prettier-ignore
        free = true;
      } catch {
        free = false;
      } finally {
        await c.query(`ROLLBACK`);
        c.release();
      }
      return create(tenant, body, key);
    };
    const final = await createSession(w, {
      label: "Final",
      is_final: true,
      starts_at: at(300).toISOString(),
      registration_closes_at: at(290).toISOString(),
    });
    expect(final.id).not.toBe(other.id);
    expect(free).toBe(true);
  });
});
