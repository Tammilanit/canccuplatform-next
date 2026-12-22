// The test run's follow-ups (#1255): a pause holds the Test Cup's sessions, a lost tick never
// makes a second Test Cup, the screens' phases count only the Test Cup's, a set-up that moves a
// session into the past ends its tick before any route is called, a session made late still has a
// minute before its close, and a failed unreadable shot is sent again without the readable one.
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { withTenant } from "@lanstage/kit";
import type { RunMatch, RunView } from "../src/types.js";
import { type StepCtx, sessionTime } from "../src/test-run/ctx.js";
import { runDue } from "../src/test-run/driver.js";
import { isMine } from "../src/test-run/matchplay.js";
import { backdate } from "../src/test-run/setup.js";
import { pauseRun, resumeRun } from "../src/test-run/store.js";
import {
  DATABASE_URL,
  T0,
  TRUNCATE,
  at,
  createSession,
  freshDatabase,
  json,
  tick,
  world,
  type World,
} from "./helpers.js";
import { lockedHeat } from "./scoring-world.js";
import { screenFeed } from "../src/screen-feed.js";
import { driverOf, fakeDevSignIn, newRun, startRun, tickAt } from "./test-run-world.js";

let pool: pg.Pool;
let w: World;

const inDemo = <T>(fn: () => Promise<T>) => withTenant("demo", fn);

const cupSessions = async (tournament: string) =>
  (
    await pool.query<{ label: string; status: string; registration_closes_at: Date }>(
      `SELECT label, status, registration_closes_at FROM tournament_sessions
       WHERE tournament_id = $1 ORDER BY starts_at`,
      [tournament],
    )
  ).rows;

describe("a session made late in a step", () => {
  test("its close is at least a minute away, whatever the scenario's minute", () => {
    const run = newRun();
    // +1:59: the scenario's +2 is one second away.
    const now = new Date(T0.getTime() + 119_000);
    const close = sessionTime({ run, now }, 2);
    expect(close.getTime() - now.getTime()).toBeGreaterThanOrEqual(60_000);
    expect(close.getTime() % 60_000).toBe(0);
    // A time well ahead stays where the scenario puts it.
    expect(sessionTime({ run, now }, 20)).toEqual(at(20));
  });
});

describe.skipIf(!DATABASE_URL)("the driver's follow-ups", () => {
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

  test("a pause holds the Test Cup's sessions; resume puts them back, later by the pause", async () => {
    const d = driverOf(w, fakeDevSignIn());
    await startRun(w, newRun());
    let run = await tickAt(w, d, 0);
    for (const m of [2, 5, 6]) run = await tickAt(w, d, m);
    const before = await cupSessions(run.tournament_id);
    expect(before.map((s) => [s.label, s.status])).toEqual([
      ["Warm-up", "registration_open"],
      ["2v2", "registration_open"],
    ]);
    await inDemo(() => w.deps.db.tenant((c) => pauseRun(c, at(6))));
    await tickAt(w, d, 7);
    // Long past the Warm-up's close (+20): the schedule closes nothing that is held.
    w.now = at(40);
    await tick(w);
    expect((await cupSessions(run.tournament_id)).map((s) => s.status)).toEqual([
      "registration_open",
      "registration_open",
    ]);
    await inDemo(() => w.deps.db.tenant((c) => resumeRun(c, at(40))));
    run = await tickAt(w, d, 40);
    const after = await cupSessions(run.tournament_id);
    expect(after.map((s) => s.registration_closes_at.getTime() - 34 * 60_000)).toEqual(
      before.map((s) => s.registration_closes_at.getTime()),
    );
    expect(run.t0.getTime()).toBe(T0.getTime() + 34 * 60_000);
    expect(run.state).toBe("running");
  });

  test("a pause no tick saw moves the Test Cup's sessions on resume, not one the PO made meanwhile", async () => {
    const d = driverOf(w, fakeDevSignIn());
    await startRun(w, newRun());
    let run = await tickAt(w, d, 0);
    for (const m of [2, 5, 6]) run = await tickAt(w, d, m);
    const before = await cupSessions(run.tournament_id);
    await inDemo(() => w.deps.db.tenant((c) => pauseRun(c, at(6))));
    // No tick while paused; the PO adds a session to the Test Cup at the times they want.
    w.now = at(20);
    const mine = await createSession(w, { tournament_id: run.tournament_id, label: "Mine" });
    await inDemo(() => w.deps.db.tenant((c) => resumeRun(c, at(40))));
    run = await tickAt(w, d, 40);
    const after = await cupSessions(run.tournament_id);
    const close = (label: string, rows: typeof after) =>
      rows.find((s) => s.label === label)?.registration_closes_at.getTime();
    expect(close("Mine", after)).toBe(new Date(mine.registration_closes_at).getTime());
    for (const s of before) expect(close(s.label, after)).toBe(s.registration_closes_at.getTime() + 34 * 60_000); // prettier-ignore
  });

  test("a pause no tick saw, then one a tick holds: the PO's session made in the first moves by the second only", async () => {
    const d = driverOf(w, fakeDevSignIn());
    await startRun(w, newRun());
    let run = await tickAt(w, d, 0);
    for (const m of [2, 5, 6]) run = await tickAt(w, d, m);
    const before = await cupSessions(run.tournament_id);
    await inDemo(() => w.deps.db.tenant((c) => pauseRun(c, at(6))));
    w.now = at(20);
    const mine = await createSession(w, { tournament_id: run.tournament_id, label: "Mine" });
    await inDemo(() => w.deps.db.tenant((c) => resumeRun(c, at(40))));
    // Paused again before any tick: this pause's tick holds the sessions (#1416).
    await inDemo(() => w.deps.db.tenant((c) => pauseRun(c, at(41))));
    await tickAt(w, d, 42);
    await inDemo(() => w.deps.db.tenant((c) => resumeRun(c, at(50))));
    run = await tickAt(w, d, 50);
    const after = await cupSessions(run.tournament_id);
    const close = (label: string) =>
      after.find((s) => s.label === label)?.registration_closes_at.getTime();
    expect(close("Mine")).toBe(new Date(mine.registration_closes_at).getTime() + 9 * 60_000);
    for (const s of before) expect(close(s.label)).toBe(s.registration_closes_at.getTime() + 43 * 60_000); // prettier-ignore
  });

  // A tick whose hold or put-back fails rolls the moves back: the run's memo must not say they
  // were made, or the next hold is skipped (or the put-back lost) and resume moves them a week
  // early (#1416).
  const failingOnce = async (tick: () => Promise<unknown>) => {
    await pool.query(`REVOKE UPDATE ON tournament_sessions FROM lanstage_tournament_app`);
    try {
      await tick();
    } finally {
      await pool.query(`GRANT UPDATE ON tournament_sessions TO lanstage_tournament_app`);
    }
  };

  test("a hold that fails once is made by the next paused tick, and resume moves by the pause", async () => {
    const d = driverOf(w, fakeDevSignIn());
    await startRun(w, newRun());
    let run = await tickAt(w, d, 0);
    for (const m of [2, 5, 6]) run = await tickAt(w, d, m);
    const before = await cupSessions(run.tournament_id);
    await inDemo(() => w.deps.db.tenant((c) => pauseRun(c, at(6))));
    await failingOnce(async () => {
      run = await tickAt(w, d, 7);
      expect(run.error).toContain("permission denied");
    });
    await tickAt(w, d, 8);
    await inDemo(() => w.deps.db.tenant((c) => resumeRun(c, at(40))));
    run = await tickAt(w, d, 40);
    const after = await cupSessions(run.tournament_id);
    expect(after.map((s) => s.registration_closes_at.getTime() - 34 * 60_000)).toEqual(
      before.map((s) => s.registration_closes_at.getTime()),
    );
  });

  test("a put-back that fails once is made by the next tick", async () => {
    const d = driverOf(w, fakeDevSignIn());
    await startRun(w, newRun());
    let run = await tickAt(w, d, 0);
    for (const m of [2, 5, 6]) run = await tickAt(w, d, m);
    const before = await cupSessions(run.tournament_id);
    await inDemo(() => w.deps.db.tenant((c) => pauseRun(c, at(6))));
    await tickAt(w, d, 7);
    await inDemo(() => w.deps.db.tenant((c) => resumeRun(c, at(40))));
    await failingOnce(async () => {
      run = await tickAt(w, d, 40);
      expect(run.error).toContain("permission denied");
    });
    run = await tickAt(w, d, 41);
    const after = await cupSessions(run.tournament_id);
    expect(after.map((s) => s.registration_closes_at.getTime() - 34 * 60_000)).toEqual(
      before.map((s) => s.registration_closes_at.getTime()),
    );
  });

  test("a Test Cup made by a tick whose end was lost is taken, not made again", async () => {
    const made = await w.call("lead", "POST", "/api/tournament/tournaments", {
      name: "Tournament",
    });
    expect(made.statusCode).toBe(201);
    const lost = await w.call("lead", "POST", "/api/tournament/tournaments", {
      name: "Test Cup abc123",
    });
    const id = (json(lost).tournament as { id: string }).id;
    const d = driverOf(w, fakeDevSignIn());
    await startRun(w, newRun());
    const run = await tickAt(w, d, 0);
    expect(run.tournament_id).toBe(id);
    const cups = await pool.query(
      `SELECT id FROM tournament_tournaments WHERE name LIKE 'Test Cup%'`,
    );
    expect(cups.rowCount).toBe(1);
  });

  test("another tournament's phase on the screens is not the Test Cup's", async () => {
    // The demo content's session under way: the screens show it live.
    await lockedHeat(w, ["p1", "p2"]);
    const feed = await inDemo(() => w.deps.db.tenant((c) => screenFeed(c, w.now)));
    expect(feed.phase?.kind).toBe("live");
    const d = driverOf(w, fakeDevSignIn());
    await startRun(w, newRun());
    const run = await tickAt(w, d, 0);
    expect(run.seen).toEqual([]);
  });

  test("a step that writes in the tick's transaction ends the tick before the next step", async () => {
    const ran: string[] = [];
    const step = (name: string, writes: boolean) => ({
      at: 0,
      who: "sim" as const,
      does: name,
      act: (x: StepCtx) => {
        ran.push(name);
        if (writes) x.wrote = true;
        return Promise.resolve("done" as const);
      },
    });
    // The steps' savepoints need a connection; these stub steps write nothing.
    const c = { query: () => Promise.resolve({ rows: [] }) };
    const x = { run: newRun(), now: T0, c, log: () => undefined } as unknown as StepCtx;
    await runDue(x, [step("backdate", true), step("make the next session", false)]);
    expect(ran).toEqual(["backdate"]);
    expect(x.run.step).toBe(1);
    await runDue({ ...x, wrote: false }, [step("backdate", true), step("make the next session", false)]); // prettier-ignore
    expect(ran).toEqual(["backdate", "make the next session"]);
  });

  test("moving a session into the past is such a write", async () => {
    const s = await createSession(w);
    const x = { run: newRun(), now: T0, deps: w.deps, log: () => undefined } as unknown as StepCtx;
    await inDemo(() =>
      w.deps.db.tenant((c) => {
        x.c = c;
        return backdate(x, s.id, at(-30));
      }),
    );
    expect(x.wrote).toBe(true);
  });

  test("a failed unreadable shot is sent again alone, not with a second readable one", async () => {
    const d = driverOf(w, fakeDevSignIn());
    await startRun(w, newRun({ scenario: "S4", phase: "lobby" }));
    let run = await tickAt(w, d, 0);
    for (let i = 0; i < 3; i++) run = await tickAt(w, d, 0);
    const s = (await pool.query(`SELECT run_id FROM tournament_sessions WHERE tournament_id = $1`, [run.tournament_id])).rows[0] as { run_id: string }; // prettier-ignore
    await w.matches.lock(s.run_id);
    w.matches.runs.get(s.run_id)?.steps.push({ step: "lock_and_start", state: "done", taken_by: null, taken_at: null, undoable: false }); // prettier-ignore
    await tickAt(w, d, 4);
    await tickAt(w, d, 5);
    // The second picture of the tick (the unreadable one) finds the quota full, once.
    const storage = w.deps.storage;
    const reserve = storage.reserve.bind(storage);
    let reserved = 0;
    storage.reserve = (bytes) =>
      ++reserved === 2 ? Promise.reject(new Error("quota full")) : reserve(bytes);
    run = await tickAt(w, d, 6);
    expect(run.error).toContain("upload a shot: 500");
    await tickAt(w, d, 7);
    const shots = await pool.query(`SELECT count(*)::int AS n FROM tournament_screens`);
    expect(shots.rows[0]).toEqual({ n: 2 });
  });
});

describe("the PO's matches under --crew me", () => {
  const run = {
    entrants: [
      { id: "e1", user_id: "u_p1" },
      { id: "e2", user_id: "u_p2" },
      { id: "e3", user_id: "u_po" },
    ],
  } as unknown as RunView;
  const match = (...ids: string[]) =>
    ({ sides: ids.map((id) => ({ entrant_ids: [id] })) }) as unknown as RunMatch;
  const x = { run: newRun({ people: { sims: [], crew: "", me: { user_id: "u_po", name: "PO", session: "po" } } }) } as unknown as StepCtx; // prettier-ignore

  test("the matches the PO plays are theirs, the others are not", () => {
    expect(isMine(x, run, match("e1", "e3"))).toBe(true);
    expect(isMine(x, run, match("e1", "e2"))).toBe(false);
  });

  test("in a run the PO did not sign up to, every match is theirs: the crew's work stays the PO's", () => {
    const without = { ...run, entrants: run.entrants.slice(0, 2) };
    expect(isMine(x, without, match("e1", "e2"))).toBe(true);
  });

  test("S4 and a set-up's earlier sessions without the PO are the simulator's", () => {
    const without = { ...run, entrants: run.entrants.slice(0, 2) };
    const s4 = { run: { ...x.run, scenario: "S4" } } as unknown as StepCtx;
    expect(isMine(s4, without, match("e1", "e2"))).toBe(false);
    expect(isMine({ ...x, hurry: true }, without, match("e1", "e2"))).toBe(false);
    expect(isMine({ ...x, hurry: true }, run, match("e1", "e3"))).toBe(true);
  });

  test("without --me no match is the PO's", () => {
    const sim = { run: newRun() } as unknown as StepCtx;
    expect(isMine(sim, run, match("e1", "e3"))).toBe(false);
  });
});
