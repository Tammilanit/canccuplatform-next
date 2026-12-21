// The test-run cleanup end to end in the tournament (#1034), the other modules faked: the name
// guard, the order, the ledger that a rerun after a crash finishes from, and the report.
import { withTenant } from "@lanstage/kit";
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import {
  CLEANUP_ORDER,
  Refused,
  SETTLE_MS,
  SETTLE_ROUNDS,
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
let failing: string | null;
/** Which of moments' cleanups count the Test Cup's leaderboard: none, every one, or from the second. */
let board: "never" | "every" | "later";
/** A module whose rows come back once after its first cleanup, as moments' tick makes them (#1163). */
let comesBack: string | null;
/** A module whose rows come back only after its residue said nothing was left once. */
let comesLate: string | null;
let slept: number[];

function fake(module: string): ModuleCleaner {
  return {
    cleanup: (_tenant, scope: TestScope) => {
      calls.push(`${module}.cleanup`);
      if (failing === module) return Promise.reject(new Error("cleanup_failed: down"));
      if (module === "screen") calls.push(`screen saw ${scope.override_ids.join(",")}`);
      const nth = calls.filter((c) => c === `${module}.cleanup`).length;
      const dropsBoard = module === "moments" && (board === "every" || (board === "later" && nth > 1)); // prettier-ignore
      return Promise.resolve({
        removed: { rows: 1, ...(dropsBoard ? { leaderboard_source: 1 } : {}) },
        ...(module === "moments" ? { override_ids: ["mo_ov1"] } : {}),
      });
    },
    residue: () => {
      calls.push(`${module}.residue`);
      const cleaned = calls.filter((c) => c === `${module}.cleanup`).length;
      const asked = calls.filter((c) => c === `${module}.residue`).length;
      if (cleaned < 2 && (comesBack === module || (comesLate === module && asked === 2)))
        return Promise.resolve({ left: { moments_story_runs: 1, moments_history: 1 } });
      return Promise.resolve({ left: left[module] ?? {} });
    },
  };
}

const deps = (): CleanupDeps => ({
  ...w.deps,
  streams: w.store,
  modules: Object.fromEntries(CLEANUP_ORDER.map((m) => [m, fake(m)])),
  sleep: (ms) => {
    slept.push(ms);
    return Promise.resolve();
  },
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
    failing = null;
    board = "never";
    comesBack = null;
    comesLate = null;
    slept = [];
  });

  // #1084: the Test Cup's standings were on the screens; the demo cup's come back.
  test("when moments drops the Test Cup's leaderboard, the default cup's is sent again", async () => {
    const before = w.typed("tournament.leaderboard.changed").length;
    await clean();
    expect(w.typed("tournament.leaderboard.changed")).toHaveLength(before);
    // The rerun, from the ledger, finds the leaderboard moments dropped.
    board = "every";
    const report = await clean();
    expect(report.removed.tournament).toMatchObject({ leaderboard_sent: 1 });
    const sent = w.typed("tournament.leaderboard.changed").slice(before);
    expect(sent.map((e) => e.data.tournament_id)).toEqual([DEMO_CUP]);
  });

  // #1253: a run stopped after moments dropped the standings left nothing for the rerun to count.
  test("a rerun after a run stopped before the restore still sends the default cup's", async () => {
    const before = w.typed("tournament.leaderboard.changed").length;
    board = "every";
    left = { moments: { moments_history: 1 } };
    const stopped = { ...deps(), sleep: () => Promise.reject(new Error("killed")) };
    await expect(withTenant("demo", () => cleanTestRun(stopped, "demo", TEST_CUP))).rejects.toThrow("killed"); // prettier-ignore
    board = "never";
    left = {};
    const report = await clean();
    expect(report.removed.tournament).toMatchObject({ leaderboard_sent: 1 });
    const sent = w.typed("tournament.leaderboard.changed").slice(before);
    expect(sent.map((e) => e.data.tournament_id)).toEqual([DEMO_CUP]);
    // Once sent, a further rerun has nothing to restore.
    expect((await clean()).removed.tournament?.leaderboard_sent).toBeUndefined();
  });

  test("a failing restore is reported, not thrown, and the rerun sends it", async () => {
    board = "every";
    const outbox = Object.create(w.deps.outbox) as typeof w.deps.outbox;
    const add = outbox.add.bind(outbox);
    outbox.add = (c, type, ...rest) =>
      type === "tournament.leaderboard.changed"
        ? Promise.reject(new Error("valkey down"))
        : add(c, type, ...rest);
    const report = await withTenant("demo", () =>
      cleanTestRun({ ...deps(), outbox }, "demo", TEST_CUP),
    );
    expect(report.clean).toBe(false);
    expect(report.failed.tournament).toMatch(/standings.*valkey down/);
    expect((await ledger())[0]?.finished_at).toBeNull();
    board = "never";
    const again = await clean();
    expect(again.removed.tournament).toMatchObject({ leaderboard_sent: 1 });
    expect(again.clean).toBe(true);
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

  test("what a module still holds after every round is listed, and the run stays unfinished", async () => {
    left = { notify: { notify_notifications: 2 } };
    const report = await clean();
    expect(report.clean).toBe(false);
    expect(formatReport(report)).toBe("notify.notify_notifications: 2");
    expect((await ledger())[0]?.finished_at).toBeNull();
    expect(calls.filter((c) => c === "notify.cleanup")).toHaveLength(1 + SETTLE_ROUNDS);
    // Only the module that held something is cleaned again.
    expect(calls.filter((c) => c === "bot.cleanup")).toHaveLength(1);
    expect(slept).toEqual(Array.from({ length: SETTLE_ROUNDS }, () => SETTLE_MS));
  });

  // A module that fails in a later round: its counts are the last it gave, not a fresh look.
  test("a module that fails after it held rows keeps its last counts, marked as such", async () => {
    left = { notify: { notify_notifications: 2 } };
    const d = deps();
    const notify = d.modules.notify as ModuleCleaner;
    let cleaned = 0;
    d.modules.notify = {
      ...notify,
      cleanup: (tenant, scope) =>
        (cleaned += 1) > 1 ? Promise.reject(new Error("down")) : notify.cleanup(tenant, scope),
    };
    const report = await withTenant("demo", () => cleanTestRun(d, "demo", TEST_CUP));
    expect(report.clean).toBe(false);
    expect(formatReport(report)).toBe(
      "notify: failed: down\nnotify.notify_notifications: 2 (last seen before it failed)",
    );
  });

  // #1163: moments' tick fired the Test Cup's item story again after moments' cleanup, while its
  // copy of the run of show still held the item agenda drops after it. One cleanup says clean.
  test("rows a module makes again after its cleanup go in a later round, and the run is clean", async () => {
    comesBack = "moments";
    const report = await clean();
    expect(report.clean).toBe(true);
    expect(formatReport(report)).toBe("clean");
    expect(calls.filter((c) => c === "moments.cleanup")).toHaveLength(2);
    expect(report.removed.moments).toMatchObject({ rows: 2 });
    // One round cleans again, the next only looks that nothing came back.
    expect(slept).toEqual([SETTLE_MS, SETTLE_MS]);
    expect((await ledger())[0]?.finished_at).not.toBeNull();
  });

  // The Test Cup's late standings reach moments after its first cleanup: the later round drops
  // them, and the demo cup's still go out again (#1084).
  test("a leaderboard a later round drops still sends the default cup's again", async () => {
    const before = w.typed("tournament.leaderboard.changed").length;
    comesBack = "moments";
    board = "later";
    const report = await clean();
    expect(report.clean).toBe(true);
    expect(report.removed.moments).toMatchObject({ leaderboard_source: 1 });
    expect(report.removed.tournament).toMatchObject({ leaderboard_sent: 1 });
    const sent = w.typed("tournament.leaderboard.changed").slice(before);
    expect(sent.map((e) => e.data.tournament_id)).toEqual([DEMO_CUP]);
  });

  // Something on its way (#1163: agenda's removal, before #1172) may make rows again after a
  // module's residue said nothing was left. A clean round is only trusted after a second look.
  test("rows that come back after a clean residue are cleaned before the run is called clean", async () => {
    comesLate = "moments";
    const report = await clean();
    expect(report.clean).toBe(true);
    expect(calls.filter((c) => c === "moments.cleanup")).toHaveLength(2);
    expect(calls.filter((c) => c === "moments.residue")).toHaveLength(4);
    expect(slept).toEqual([SETTLE_MS, SETTLE_MS, SETTLE_MS]);
    expect((await ledger())[0]?.finished_at).not.toBeNull();
  });

  test("a second cleanup after a clean one is a no-op that says clean", async () => {
    await clean();
    calls = [];
    const again = await clean();
    expect(again.clean).toBe(true);
    expect(Object.values(again.removed.tournament ?? {}).every((n) => n === 0)).toBe(true);
  });
});

describe("the cleanup's report", () => {
  // The tournament's failure is the standings' re-send after its own residue was counted (#1416):
  // that count is current, not one a failed module gave last.
  test("the tournament's own residue is never marked as last seen before a failure", () => {
    const text = formatReport({
      removed: {},
      left: { tournament: { tournament_sessions: 1 }, notify: { notify_notifications: 2 } },
      failed: { tournament: "sending the default cup's standings again: down", notify: "down" },
      clean: false,
    });
    expect(text.split("\n")).toEqual([
      "tournament: failed: sending the default cup's standings again: down",
      "notify: failed: down",
      "tournament.tournament_sessions: 1",
      "notify.notify_notifications: 2 (last seen before it failed)",
    ]);
  });
});
