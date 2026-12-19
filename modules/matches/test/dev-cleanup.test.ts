// The test-run cleanup's matches part (#1034; contracts/matches.md, Dev only): the run's runs go
// with everything under them, only on a dev server and only for the tournament; others stay.
import { ServiceIdentity } from "@lanstage/kit";
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { buildApp } from "../src/app.js";
import {
  DATABASE_URL,
  SERVICE_KEY,
  TRUNCATE,
  createRun,
  freshDatabase,
  json,
  world,
  type World,
} from "./helpers.js";

let pool: pg.Pool;
let w: World;

const scopeOf = (sessions: string[], runs: string[], sims: string[] = []) => ({
  tournament_id: "tn_test",
  session_ids: sessions,
  run_ids: runs,
  match_ids: [],
  user_ids: sims,
  sim_user_ids: sims,
  event_ids: [],
  agenda_event_ids: [],
  agenda_item_ids: [],
  art_urls: [],
  override_ids: [],
});

async function dev(path: "cleanup" | "residue", scope: unknown, module = "tournament", on = w) {
  const caller = new ServiceIdentity({ module, key: SERVICE_KEY });
  return on.app.inject({
    method: "POST",
    url: `/internal/matches/dev/${path}?tenant_id=demo`,
    headers: { host: "matches:8080", ...caller.headers("matches") },
    payload: scope as Record<string, unknown>,
  });
}

const count = async (table: string) =>
  Number(((await pool.query(`SELECT count(*) n FROM ${table}`)).rows[0] as { n: string }).n);

describe.skipIf(!DATABASE_URL)("the dev-only test-run cleanup", () => {
  beforeAll(async () => {
    pool = await freshDatabase();
  });
  afterAll(async () => {
    await pool.end();
  });
  beforeEach(async () => {
    await pool.query(TRUNCATE);
    w = await world(pool, { devTools: true });
  });

  test("refused outside dev (no such path) and for any caller but the tournament", async () => {
    const off = await world(pool);
    expect((await dev("cleanup", scopeOf([], []), "tournament", off)).statusCode).toBe(404);
    expect((await dev("residue", scopeOf([], []), "tournament", off)).statusCode).toBe(404);
    expect((await dev("cleanup", scopeOf([], []), "screen")).statusCode).toBe(403);
    const app = buildApp({ ...w.deps, devTools: false });
    await app.ready();
    const r = await app.inject({
      method: "POST",
      url: "/internal/matches/dev/cleanup?tenant_id=demo",
    });
    expect(r.statusCode).toBe(404);
  });

  test("the run's runs go with everything under them; another session's run stays", async () => {
    const test = await createRun(w, { owner_id: "ts_test1" });
    const other = await createRun(w, { owner_id: "ts_demo1" });
    await pool.query(
      `INSERT INTO matches_idempotency (tenant_id, caller, key, at) VALUES
       ('demo', 'user:sim-t1-1', 'k-sim', now()), ('demo', 'user:u_po', 'k-po', now())`,
    );
    await pool.query(
      `INSERT INTO matches_outbox (tenant_id, event) VALUES ('demo', $1), ('demo', $2)`,
      [
        JSON.stringify({ data: { run_id: test.id } }),
        JSON.stringify({ data: { run_id: other.id } }),
      ],
    );
    const scope = scopeOf(["ts_test1"], [test.id], ["sim-t1-1"]);
    expect(json(await dev("residue", scope)).left).toMatchObject({ matches_runs: 1 });
    const r = await dev("cleanup", scope);
    expect(r.statusCode).toBe(200);
    expect(json(r).removed).toMatchObject({ matches_runs: 1, matches_outbox: 1, matches_idempotency: 1 }); // prettier-ignore
    const runs = await pool.query(`SELECT id FROM matches_runs`);
    expect(runs.rows).toEqual([{ id: other.id }]);
    const entrants = await pool.query(`SELECT DISTINCT run_id FROM matches_entrants`);
    expect(entrants.rows).toEqual([{ run_id: other.id }]);
    expect(await count("matches_outbox")).toBe(1);
    const keys = await pool.query(
      `SELECT caller FROM matches_idempotency WHERE caller LIKE 'user:%'`,
    );
    expect(keys.rows).toEqual([{ caller: "user:u_po" }]);
    expect(json(await dev("residue", scope)).left).toEqual({});
    expect(json(await dev("cleanup", scope)).removed).toEqual({});
  });
});
