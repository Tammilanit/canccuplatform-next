// The test-run command's verbs (#1041): start's checks and its one-run rule, the open final S3
// refuses, next, and cleanup's order (the driver stops, the Test Cup is cleaned, sessions end).
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { Refused } from "../src/test-cleanup/run.js";
import {
  type CommandDeps,
  Usage,
  checkStart,
  cleanupCommand,
  nextCommand,
  readActive,
  startCommand,
  waitForSetUp,
} from "../src/test-run/commands.js";
import { formatStatus } from "../src/test-run/status.js";
import {
  DATABASE_URL,
  T0,
  TRUNCATE,
  createSession,
  freshDatabase,
  world,
  type World,
} from "./helpers.js";
import { fakeDevSignIn, newRun, startRun } from "./test-run-world.js";

const START = { scenario: "S1", phase: null, crew: "sim", me: null, speed: "fast" };

describe("start's arguments", () => {
  test("refused with the usage", () => {
    expect(() => {
      checkStart({ ...START, scenario: "S5" });
    }).toThrow(Usage);
    expect(() => {
      checkStart({ ...START, scenario: "S4" });
    }).toThrow("S4 needs --phase");
    expect(() => {
      checkStart({ ...START, scenario: "S4", phase: "dance" });
    }).toThrow(Usage);
    expect(() => {
      checkStart({ ...START, phase: "lobby" });
    }).toThrow("--phase is for S4 only");
    expect(() => {
      checkStart({ ...START, crew: "me" });
    }).toThrow("--crew me needs --me");
    expect(() => {
      checkStart({ ...START, speed: "slow" });
    }).toThrow(Usage);
    expect(() => {
      checkStart({ ...START, scenario: "S4", phase: "champion" });
    }).not.toThrow();
  });
});

describe("the status", () => {
  test("who acts next, what the screen shows, what it has seen", () => {
    const text = formatStatus(
      newRun({ crew: "me", me: "u_po", step: 1, tournament_id: "tt_1", seen: ["last_call"] }),
      [{ label: "Warm-up", status: "registration_open", starts_at: new Date(T0.getTime() + 25 * 60_000) }], // prettier-ignore
      { kind: "last_call", session: "Demo Game Warm-up" },
    );
    expect(text).toContain("Test Cup tt_1");
    expect(text).toContain("Warm-up: registration_open, starts 16:25");
    expect(text).toContain("screen: last_call · Demo Game Warm-up");
    expect(text).toContain("seen: last_call");
    expect(text).toContain("next: create the Warm-up (starts +25, closes +20) at 16:02 — you");
    expect(formatStatus(newRun({ step: 1 }), [], null)).toContain("— the simulator");
  });
});

let pool: pg.Pool;
let w: World;

describe.skipIf(!DATABASE_URL)("the verbs", () => {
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

  const deps = (o: Partial<CommandDeps> = {}): CommandDeps => ({
    db: w.deps.db,
    now: () => w.now,
    admin: fakeDevSignIn(),
    cleanup: () => Promise.resolve({ text: "clean", clean: true }),
    ...o,
  });

  test("one run at a time; a run id admin takes", async () => {
    const run = await startCommand(deps(), "demo", START);
    expect(run.id).toMatch(/^[a-z0-9]{6}$/);
    await expect(startCommand(deps(), "demo", START)).rejects.toThrow(
      `run ${run.id} (Test Cup ) is running: cleanup first`,
    );
  });

  test("S3 and the final phases are refused while another final is open", async () => {
    await createSession(w, { is_final: true, mode: "solo_rounds", rounds: 3 });
    await expect(startCommand(deps(), "demo", { ...START, scenario: "S3" })).rejects.toThrow(
      /Demo Game is open: cancel it by hand on the crew page first/,
    );
    await expect(
      startCommand(deps(), "demo", { ...START, scenario: "S4", phase: "race" }),
    ).rejects.toThrow(Refused);
    await startCommand(deps(), "demo", { ...START, scenario: "S4", phase: "lobby" });
  });

  test("start waits for the set-up the driver does", async () => {
    const run = await startCommand(deps(), "demo", START);
    let polls = 0;
    const done = await waitForSetUp(deps(), "demo", run.id, {
      timeoutMs: 10_000,
      pollMs: 1,
      sleep: async () => {
        polls += 1;
        await pool.query(`UPDATE tournament_test_runs SET step = 1, tournament_id = 'tt_9'`);
      },
    });
    expect(polls).toBe(1);
    expect(done.tournament_id).toBe("tt_9");
  });

  test("next hands the current step to the simulator", async () => {
    await startRun(w, newRun({ crew: "me", me: "u_po" }));
    await nextCommand(deps(), "demo");
    expect((await readActive(deps(), "demo"))?.next_requested).toBe(true);
  });

  test("cleanup: the Test Cup, then the run's sign-ins; cleaned only when clean", async () => {
    await startRun(w, newRun({ tournament_id: "tt_1" }));
    const admin = fakeDevSignIn();
    const asked: string[] = [];
    let left = true;
    const d = deps({
      admin,
      cleanup: async (_t, id) => {
        const state = (await pool.query(`SELECT state FROM tournament_test_runs`)).rows[0] as { state: string }; // prettier-ignore
        asked.push(`${id} while ${state.state}`);
        return left ? { text: "matches.runs: 1", clean: false } : { text: "clean", clean: true };
      },
    });
    const first = await cleanupCommand(d, "demo", null);
    expect(first.clean).toBe(false);
    expect(first.text).toBe("matches.runs: 1\nadmin: 1 signed-in people ended");
    expect((await readActive(d, "demo"))?.state).toBe("cleaning");
    left = false;
    const second = await cleanupCommand(d, "demo", null);
    expect(second).toEqual({ text: "admin: 1 signed-in people ended\nclean", clean: true });
    expect(asked).toEqual(["tt_1 while cleaning", "tt_1 while cleaning"]);
    expect(admin.revoked).toEqual(["abc123", "abc123"]);
    expect(await readActive(d, "demo")).toBeNull();
    // A new run may start now; the cleaned one is cleaned again by its id, still clean.
    await startCommand(d, "demo", START);
    expect((await cleanupCommand(d, "demo", "abc123")).clean).toBe(true);
  });

  test("cleanup --force: a cleanup that keeps failing still ends the run, saying what is left", async () => {
    await startRun(w, newRun({ tournament_id: "tt_1" }));
    const d = deps({ cleanup: () => Promise.resolve({ text: "matches.runs: 1", clean: false }) });
    const forced = await cleanupCommand(d, "demo", null, true);
    expect(forced.clean).toBe(false);
    expect(forced.text).toBe(
      "matches.runs: 1\nadmin: 1 signed-in people ended\nforced: the run is cleaned; what is left above stays",
    );
    expect(await readActive(d, "demo")).toBeNull();
    const row = (await pool.query(`SELECT me, people, memo FROM tournament_test_runs`)).rows[0] as { me: unknown; people: unknown; memo: unknown }; // prettier-ignore
    expect(row).toEqual({ me: null, people: { sims: [], crew: "", me: null }, memo: {} });
    await startCommand(d, "demo", START);
  });

  test("cleanup --force ends the run also when the cleanup and the revoke throw", async () => {
    await startRun(w, newRun({ tournament_id: "tt_1" }));
    const admin = { ...fakeDevSignIn(), revoke: () => Promise.reject(new Error("admin down")) };
    const d = deps({
      admin,
      cleanup: () => Promise.reject(new Refused("there is no tournament tt_1: nothing changed")),
    });
    const tried = await cleanupCommand(d, "demo", null);
    expect(tried).toEqual({
      text: "cleanup: failed: there is no tournament tt_1: nothing changed\nadmin: failed: admin down",
      clean: false,
    });
    expect((await readActive(d, "demo"))?.state).toBe("cleaning");
    const forced = await cleanupCommand(d, "demo", null, true);
    expect(forced.clean).toBe(false);
    expect(forced.text).toMatch(/admin: failed: admin down\nforced: the run is cleaned/);
    expect(await readActive(d, "demo")).toBeNull();
  });

  test("a cleaned run keeps nobody: the PO's id and name, the sims' ids in the memo and the ended sessions go", async () => {
    const po = { user_id: "u_po", name: "Product Owner", session: "po-session" };
    const people = { sims: [{ user_id: "u_p1", name: "Player 1", session: "p1" }], crew: "lead", me: po }; // prettier-ignore
    const memo = { no_show: { s1: "u_p2" }, signed: { u_p3: 1 }, sessions: { crew: "sess_c" } };
    await startRun(w, newRun({ tournament_id: "tt_1", crew: "me", me: "u_po", people, memo }));
    const d = deps({ admin: fakeDevSignIn() });
    const first = await cleanupCommand(d, "demo", null);
    expect(first.clean).toBe(true);
    const row = (await pool.query(`SELECT me, people, memo FROM tournament_test_runs`)).rows[0] as { me: unknown; people: unknown; memo: unknown }; // prettier-ignore
    expect(row).toEqual({ me: null, people: { sims: [], crew: "", me: null }, memo: {} });
    expect(JSON.stringify(row)).not.toMatch(/u_po|Product Owner|po-session|p1|u_p2|u_p3|sess_c/);
  });
});
