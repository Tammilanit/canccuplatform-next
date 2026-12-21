// The tournament's status for admin's control center (contracts/tournament.md, Status; #744): the
// sessions running now and when the next one starts, for the Tournament tile.
import type pg from "pg";
import { ServiceIdentity } from "@lanstage/kit";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import {
  DATABASE_URL,
  SERVICE_KEY,
  TRUNCATE,
  at,
  createSession,
  freshDatabase,
  world,
  type World,
} from "./helpers.js";

let pool: pg.Pool;
let w: World;

const status = (tenant: string, module: string | null = "admin") =>
  w.app.inject({
    method: "GET",
    url: `/internal/tournament/status?tenant_id=${tenant}`,
    headers: {
      host: "tournament:8080",
      ...(module === null
        ? {}
        : new ServiceIdentity({ module, key: SERVICE_KEY }).headers("tournament")),
    },
  });

describe.skipIf(!DATABASE_URL)("the tournament's status for admin", () => {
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

  test("counts the running sessions and names the next start", async () => {
    expect((await status("demo")).json()).toEqual({ sessions_running: 0, next_session_at: null });
    const first = await createSession(w, {
      starts_at: at(30).toISOString(),
      registration_closes_at: at(20).toISOString(),
    });
    await createSession(w, { starts_at: at(120).toISOString() });
    expect((await status("demo")).json()).toEqual({
      sessions_running: 0,
      next_session_at: at(30).toISOString(),
    });
    // The first one runs: the next start is the later session's.
    await pool.query(`UPDATE tournament_sessions SET status = 'running' WHERE id = $1`, [first.id]);
    expect((await status("demo")).json()).toEqual({
      sessions_running: 1,
      next_session_at: at(120).toISOString(),
    });
  });

  test("answers only admin's service identity, and 404 for an event it does not know", async () => {
    const refused = await status("demo", "screen");
    expect(refused.statusCode).toBe(403);
    expect(refused.json<{ error: { code: string } }>().error.code).toBe("service_forbidden");
    expect((await status("demo", null)).statusCode).toBe(401);
    expect((await status("nowhere")).statusCode).toBe(404);
  });
});
