// The demo cup's seed removes its old sessions as `DELETE /api/tournament/sessions/{id}` does
// (#1255): their runs are cancelled with the same reason the players see, each removal leaves its
// history line, and a session's art copy goes with it. The seed also notes the event, so the
// schedule runs the cup before anyone opens a page.
import { fileURLToPath } from "node:url";
import { withTenant } from "@lanstage/kit";
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { type Cup, demoCup, seedDemoCup } from "../src/dev-seed.js";
import { sweepFiles } from "../src/file-drops.js";
import { DATABASE_URL, TRUNCATE, at, freshDatabase, json, world, type World } from "./helpers.js";

let pool: pg.Pool;
let w: World;
let cup: Cup;
const DEMO = fileURLToPath(new URL("../../../events/demo", import.meta.url));
const ZONE = "Europe/Helsinki";
const DAY = 24 * 60;

const seed = (force = false) =>
  withTenant("demo", () => seedDemoCup(w.deps, "demo", cup, ZONE, force));

type Row = Record<string, unknown>;

async function sessions(): Promise<Row[]> {
  return json(await w.call(null, "GET", "/api/tournament/sessions")).sessions as Row[];
}

describe.skipIf(!DATABASE_URL)("the demo cup's removals", () => {
  beforeAll(async () => {
    pool = await freshDatabase();
    cup = await demoCup(DEMO);
  });
  afterAll(async () => {
    await pool.end();
  });
  beforeEach(async () => {
    await pool.query(TRUNCATE);
    w = await world(pool);
  });

  test("a moved cup cancels its old runs with the removal's reason and a history line each", async () => {
    await seed();
    const old = await sessions();
    w.now = at(DAY);
    await seed();
    const cancels = w.matches.calls.filter((c) => c.call === "cancel");
    expect(cancels.map((c) => c.body)).toEqual(
      old.map(() => ({ reason: "The session was removed." })),
    );
    const { rows } = await pool.query(
      `SELECT session_id, actor_user_id, actor_name FROM tournament_history
       WHERE action = 'session.removed' ORDER BY session_id`,
    );
    expect(rows).toEqual(
      old
        .map((s) => s.id as string)
        .sort()
        .map((id) => ({ session_id: id, actor_user_id: null, actor_name: "the demo seed" })),
    );
    // The seed's own lines are no change by hand: a later day moves the cup again.
    w.now = at(2 * DAY);
    expect(await seed()).toEqual(["moved Demo Game Cup's 3 sessions to today and tomorrow"]);
  });

  test("a restored session's art copy goes with it, its bytes given back by the sweep", async () => {
    await seed();
    const [first] = await sessions();
    const changed = await w.call("lead", "PATCH", `/api/tournament/sessions/${String(first?.id)}`, {
      game: { id: null, name: "Old Quake" },
    });
    expect(changed.statusCode).toBe(200);
    const art = ((json(changed).session as Row).game as { art_url: string }).art_url;
    expect(art).toMatch(/^\/api\/tournament\/art\//);
    expect(w.reserved).toBeGreaterThan(0);
    await seed(true);
    expect((await w.call(null, "GET", art)).statusCode).toBe(404);
    // Recorded to drop with the seed's commit, never removed inline (#1431).
    expect(w.reserved).toBeGreaterThan(0);
    expect(await withTenant("demo", () => sweepFiles(w.deps))).toBe(1);
    expect(w.reserved).toBe(0);
  });

  test("the seed notes the event, so the schedule reaches the cup before any page is opened", async () => {
    await seed();
    const { rows } = await pool.query(`SELECT tenant_id FROM tournament_tenants`);
    expect(rows).toEqual([{ tenant_id: "demo" }]);
  });
});
