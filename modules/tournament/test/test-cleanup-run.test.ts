// The test-run cleanup end to end in the tournament (#1034), the other modules faked: the name
// guard, the order, the ledger that a rerun after a crash finishes from, and the report.
import { withTenant } from "@canccu/kit";
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import {
  CLEANUP_ORDER,
  Refused,
  type CleanupDeps,
  type ModuleCleaner,
  cleanTestRun,
  formatReport,
} from "../src/test-cleanup/run.js";
import type { TestScope } from "../src/test-cleanup/scope.js";
import { DATABASE_URL, TRUNCATE, freshDatabase, world, type World } from "./helpers.js";
import { DEMO_CUP, TEST_CUP, seedTestCup } from "./test-cleanup-world.js";

let pool: pg.Pool;
let w: World;
let calls: string[];
let left: Record<string, Record<string, number>>;
/** What a module makes of the run after its cleanup answered, seen by the first residue only. */
let straggling: Map<string, Record<string, number>>;
let failing: string | null;
let boardRemoved: boolean;

function fake(module: string): ModuleCleaner {
  return {
    cleanup: (_tenant, scope: TestScope) => {
      calls.push(`${module}.cleanup`);
      if (failing === module) return Promise.reject(new Error("cleanup_failed: down"));
      if (module === "screen") calls.push(`screen saw ${scope.override_ids.join(",")}`);
      return Promise.resolve({
        removed: { rows: 1, ...(module === "moments" && boardRemoved ? { leaderboard_source: 1 } : {}) }, // prettier-ignore
        ...(module === "moments" ? { override_ids: ["mo_ov1"] } : {}),
      });
    },
    residue: () => {
      calls.push(`${module}.residue`);
      const late = straggling.get(module);
      straggling.delete(module);
      return Promise.resolve({ left: late ?? left[module] ?? {} });
    },
  };
}

const deps = (): CleanupDeps => ({
  ...w.deps,
  streams: w.store,
  modules: Object.fromEntries(CLEANUP_ORDER.map((m) => [m, fake(m)])),
  settleMs: 0,
});
const clean = (id = TEST_CUP) => withTenant("demo", () => cleanTestRun(deps(), "demo", id));
const ledger = async () =>
  (await pool.query(`SELECT tournament_id, finished_at, scope FROM tournament_test_cleanups`))
    .rows as { tournament_id: string; finished_at: Date | null; scope: TestScope }[];

describe.skipIf(!DATABASE_URL)("the test-run cleanup", () => {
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
    await seedTestCup(w);
    calls = [];
    left = {};
    straggling = new Map();
    failing = null;
    boardRemoved = false;
  });

  // #1084: the Test Cup's standings were on the screens; the demo cup's come back.
  test("when moments drops the Test Cup's leaderboard, the default cup's is sent again", async () => {
    const before = w.typed("tournament.leaderboard.changed").length;
    await clean();
    expect(w.typed("tournament.leaderboard.changed")).toHaveLength(before);
    // The rerun, from the ledger, finds the leaderboard moments dropped.
    boardRemoved = true;
    const report = await clean();
    expect(report.removed.tournament).toMatchObject({ leaderboard_sent: 1 });
    const sent = w.typed("tournament.leaderboard.changed").slice(before);
    expect(sent.map((e) => e.data.tournament_id)).toEqual([DEMO_CUP]);
  });

  test("refuses the event's default tournament and one that is not a Test Cup", async () => {
    await expect(clean(DEMO_CUP)).rejects.toThrow(Refused);
    await pool.query(
      `INSERT INTO tournament_tournaments (tenant_id, id, name, is_default, settings, created_at)
       VALUES ('demo', 'tn_spring', 'Spring Cup', false, '{}', now())`,
    );
    await expect(clean("tn_spring")).rejects.toThrow(/not a Test Cup/);
    await expect(clean("tn_nothing")).rejects.toThrow(Refused);
    expect(calls).toEqual([]);
    expect(await ledger()).toEqual([]);
  });

  test("the modules in order, moments' overrides passed on to screen, then clean", async () => {
    const report = await clean();
    expect(calls.filter((c) => c.endsWith(".cleanup"))).toEqual(
      CLEANUP_ORDER.map((m) => `${m}.cleanup`),
    );
    expect(calls).toContain("screen saw mo_ov1");
    expect(report.clean).toBe(true);
    expect(formatReport(report)).toBe("clean");
    const [row] = await ledger();
    expect(row?.finished_at).not.toBeNull();
    expect(row?.scope.override_ids).toEqual(["mo_ov1"]);
    const cup = await pool.query(`SELECT 1 FROM tournament_tournaments WHERE id = $1`, [TEST_CUP]);
    expect(cup.rowCount).toBe(0);
  });

  test("a module that fails leaves the run unfinished; the rerun finishes it from the ledger", async () => {
    failing = "bot";
    const report = await clean();
    expect(report.clean).toBe(false);
    expect(formatReport(report)).toContain("bot: failed: cleanup_failed: down");
    // The Test Cup's own rows went anyway: only the ledger still knows the run.
    expect((await ledger())[0]?.finished_at).toBeNull();
    failing = null;
    calls = [];
    const again = await clean();
    expect(again.clean).toBe(true);
    expect(calls).toContain("bot.cleanup");
    expect((await ledger())[0]?.scope.session_ids).toHaveLength(5);
  });

  test("what a module still holds is listed, and the run stays unfinished", async () => {
    left = { notify: { notify_notifications: 2 } };
    const report = await clean();
    expect(report.clean).toBe(false);
    expect(formatReport(report)).toBe("notify.notify_notifications: 2");
    expect((await ledger())[0]?.finished_at).toBeNull();
  });

  // #1127: moments' tick fired an item story from its copy of the agenda after its cleanup answered.
  test("what a module makes after its cleanup goes in another pass, and the run is clean", async () => {
    straggling = new Map([["moments", { moments_story_runs: 1, moments_history: 2 }]]);
    const report = await clean();
    expect(calls.filter((c) => c.startsWith("moments."))).toEqual([
      "moments.cleanup",
      "moments.residue",
      "moments.cleanup",
      "moments.residue",
    ]);
    expect(calls.filter((c) => c === "notify.cleanup")).toHaveLength(1);
    expect(report.clean).toBe(true);
    expect(report.removed.moments).toMatchObject({ rows: 2 });
    expect((await ledger())[0]?.finished_at).not.toBeNull();
  });

  test("what a module still holds after every pass is listed", async () => {
    left = { moments: { moments_story_runs: 1 } };
    const report = await clean();
    expect(calls.filter((c) => c === "moments.cleanup").length).toBeGreaterThan(1);
    expect(formatReport(report)).toBe("moments.moments_story_runs: 1");
  });

  test("a second cleanup after a clean one is a no-op that says clean", async () => {
    await clean();
    calls = [];
    const again = await clean();
    expect(again.clean).toBe(true);
    expect(Object.values(again.removed.tournament ?? {}).every((n) => n === 0)).toBe(true);
  });
});
