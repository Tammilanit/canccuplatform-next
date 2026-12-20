// The test-run cleanup's scope (#1034): what the Test Cup holds, its people and the events on the
// streams that name it, never the Demo Game Cup's.
import { tenantStream, withTenant } from "@lanstage/kit";
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { gatherScope } from "../src/test-cleanup/scope.js";
import { DATABASE_URL, TRUNCATE, freshDatabase, world, type World } from "./helpers.js";
import { TEST_CUP, seedTestCup, type Seeded } from "./test-cleanup-world.js";

let pool: pg.Pool;
let w: World;
let seeded: Seeded;

async function agendaEvent(type: string, data: Record<string, unknown>) {
  const id = `ag_${Math.random().toString(16).slice(2, 10)}`;
  const event = { id, type, source: "agenda", tenant: "demo", version: 1, data };
  await w.store.xadd(
    tenantStream("agenda", "demo"),
    { event: JSON.stringify(event) },
    { maxlen: 10_000, approximate: true },
  );
  return id;
}

const gather = () =>
  withTenant("demo", () =>
    w.deps.db.tenant((c) => gatherScope(c, w.store, "demo", TEST_CUP, null)),
  );

describe.skipIf(!DATABASE_URL)("the test run's scope", () => {
  beforeAll(async () => {
    pool = await freshDatabase();
  });
  afterAll(async () => {
    await pool.end();
  });
  beforeEach(async () => {
    await pool.query(TRUNCATE);
    await pool.query(`TRUNCATE tournament_test_cleanups`);
    w = await world(pool);
    seeded = await seedTestCup(w);
  });

  test("the Test Cup's sessions, runs, matches, people and events, nothing of the Demo Game Cup", async () => {
    const scope = await gather();
    expect(scope.tournament_id).toBe(TEST_CUP);
    expect(scope.session_ids.sort()).toEqual(Object.values(seeded.sessions).sort());
    expect(scope.run_ids.sort()).toEqual([...seeded.runs].sort());
    const matches = await pool.query(
      `SELECT m.id FROM tournament_matches m JOIN tournament_sessions s ON s.id = m.session_id
       WHERE s.tournament_id = $1 ORDER BY m.id`,
      [TEST_CUP],
    );
    expect(scope.match_ids).toContain(seeded.match);
    expect(scope.match_ids).toEqual(matches.rows.map((r: { id: string }) => r.id));
    expect(scope.user_ids.sort()).toEqual(["sim-t1-1", "sim-t1-2", "u_po"]);
    expect(scope.sim_user_ids.sort()).toEqual(["sim-t1-1", "sim-t1-2"]);
    // The sessions' own events (added, sign-up opened) are the run's too.
    expect(scope.event_ids).toEqual(expect.arrayContaining(seeded.testEvents));
    const demo = w
      .events()
      .filter((e) => JSON.stringify(e.data).includes(seeded.demoSession))
      .map((e) => e.id);
    expect(demo).toContain(seeded.demoEvent);
    expect(scope.event_ids.filter((id) => demo.includes(id))).toEqual([]);
    expect(scope.override_ids).toEqual([]);
  });

  test("agenda events about the run's items, found by the session and then by the item", async () => {
    const added = await agendaEvent("agenda.item.added", {
      item: { id: "it_test", links: { tournament_session_id: seeded.sessions.open } },
    });
    const removed = await agendaEvent("agenda.item.removed", { item_id: "it_test" });
    await agendaEvent("agenda.item.added", {
      item: { id: "it_demo", links: { tournament_session_id: seeded.demoSession } },
    });
    const scope = await gather();
    expect(scope.agenda_item_ids).toEqual(["it_test"]);
    expect(scope.agenda_event_ids.sort()).toEqual([added, removed].sort());
  });

  test("the game art of the run's sessions", async () => {
    await withTenant("demo", () =>
      w.deps.db.tenant((c) =>
        c.query(`UPDATE tournament_sessions SET game_art_url = $2 WHERE id = $1`, [
          seeded.sessions.open,
          "/files/demo/games/arena.png",
        ]),
      ),
    );
    expect((await gather()).art_urls).toEqual(["/files/demo/games/arena.png"]);
  });

  test("an earlier scope is kept: a rerun after the rows went still knows them", async () => {
    const first = await gather();
    await pool.query(`DELETE FROM tournament_sessions`);
    const again = await withTenant("demo", () =>
      w.deps.db.tenant((c) => gatherScope(c, w.store, "demo", TEST_CUP, first)),
    );
    expect(again.session_ids.sort()).toEqual([...first.session_ids].sort());
    expect(again.user_ids.sort()).toEqual([...first.user_ids].sort());
  });
});
