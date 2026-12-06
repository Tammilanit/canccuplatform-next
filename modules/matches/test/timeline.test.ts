// The game master's timeline (design section 5): steps as data, "not needed" per mode, undo
// until Lock, who runs it, and two crew members pressing one step at once.
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import {
  DATABASE_URL,
  TRUNCATE,
  createRun,
  errorCode,
  freshDatabase,
  json,
  runOf,
  step,
  world,
  type World,
} from "./helpers.js";

let pool: pg.Pool;
let w: World;

describe.skipIf(!DATABASE_URL)("the timeline", () => {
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

  const take = (run: string, s: string, who = "mika", key?: string) =>
    w.call(who, "POST", `/api/matches/runs/${run}/steps/${s}`, {}, key ? { key } : {});

  test("a run's steps in order; solo one match does not need teams or the announce", async () => {
    const run = await createRun(w);
    expect(run.steps.map((s) => [s.step, s.state])).toEqual([
      ["move_to_lobby", "pending"],
      ["take_roster", "pending"],
      ["make_teams", "not_needed"],
      ["announce", "not_needed"],
      ["lock_and_start", "pending"],
      ["start_scoring", "pending"],
      ["score_ready", "pending"],
    ]);
    const bracket = await createRun(w, {
      mode: "team_best_of_n",
      team_size: 2,
      template: "single_elimination",
      entrants: [],
    });
    expect(bracket.steps.filter((s) => s.state === "not_needed").map((s) => s.step)).toEqual([
      "start_scoring",
    ]);
  });

  test("each step says who took it and when; Lock needs the steps before it", async () => {
    const run = await createRun(w, { mode: "team_best_of_n", team_size: 2, best_of: 3 });
    const early = await take(run.id, "lock_and_start");
    expect(early.statusCode).toBe(409);
    expect(errorCode(early)).toBe("step_out_of_order");
    const r = await take(run.id, "move_to_lobby");
    expect(r.statusCode).toBe(200);
    const moved = step(runOf(r), "move_to_lobby");
    expect(moved).toMatchObject({ state: "done", taken_by: { name: "Mika" } });
  });

  test("undo until Lock, the latest step first; after Lock only cancel, delay or restart", async () => {
    const run = await createRun(w);
    await take(run.id, "move_to_lobby");
    await take(run.id, "take_roster");
    const wrong = await w.call("mika", "DELETE", `/api/matches/runs/${run.id}/steps/move_to_lobby`);
    expect(errorCode(wrong)).toBe("step_out_of_order");
    const undone = await w.call("mika", "DELETE", `/api/matches/runs/${run.id}/steps/take_roster`);
    expect(undone.statusCode).toBe(200);
    expect(step(runOf(undone), "take_roster")?.state).toBe("pending");
    expect(step(runOf(undone), "move_to_lobby")?.undoable).toBe(true);

    const locked = await take(run.id, "lock_and_start");
    expect(runOf(locked).state).toBe("locked");
    const after = await w.call(
      "mika",
      "DELETE",
      `/api/matches/runs/${run.id}/steps/lock_and_start`,
    );
    expect(errorCode(after)).toBe("run_locked");
    const lobby = await w.call("mika", "DELETE", `/api/matches/runs/${run.id}/steps/move_to_lobby`);
    expect(errorCode(lobby)).toBe("run_locked");

    const delayed = await w.call("mika", "POST", `/api/matches/runs/${run.id}/delay`, {
      minutes: 10,
    });
    expect(json(delayed).run).toMatchObject({ delay_minutes: 10 });
    const restarted = await w.call("mika", "POST", `/api/matches/runs/${run.id}/restart`, {});
    expect(json(restarted).run).toMatchObject({ restarts: 1, state: "locked" });
    const cancelled = await w.call("mika", "POST", `/api/matches/runs/${run.id}/cancel`, {
      reason: "power cut",
    });
    expect(json(cancelled).run).toMatchObject({ state: "cancelled", cancel_reason: "power cut" });
    expect(errorCode(await take(run.id, "start_scoring"))).toBe("run_cancelled");
  });

  test("Run this session and take-over are one call each and say who held it", async () => {
    const run = await createRun(w);
    const first = await w.call("mika", "POST", `/api/matches/runs/${run.id}/runner`, {});
    expect(json(first)).toMatchObject({ runner: { name: "Mika" }, previous: null });
    const refused = await w.call("sanna", "POST", `/api/matches/runs/${run.id}/runner`, {});
    expect(errorCode(refused)).toBe("runner_elsewhere");
    expect(errorCode(await take(run.id, "move_to_lobby", "sanna"))).toBe("runner_elsewhere");
    const over = await w.call("sanna", "POST", `/api/matches/runs/${run.id}/runner`, {
      take_over: true,
    });
    expect(json(over)).toMatchObject({ runner: { name: "Sanna" }, previous: { name: "Mika" } });
    expect(runOf(over).runner?.name).toBe("Sanna");
    const changed = w.events().filter((e) => e.type === "matches.run.runner_changed");
    expect(changed.at(-1)?.data).toMatchObject({
      previous: { name: "Mika" },
      runner: { name: "Sanna" },
    });
  });

  test("pressing a step makes the presser the runner when nobody runs it", async () => {
    const run = await createRun(w);
    expect(runOf(await take(run.id, "move_to_lobby")).runner?.name).toBe("Mika");
  });

  test("a double tap with one key takes the step once and answers the same", async () => {
    const run = await createRun(w);
    await take(run.id, "move_to_lobby");
    const a = await take(run.id, "lock_and_start", "mika", "double-tap-key");
    const b = await take(run.id, "lock_and_start", "mika", "double-tap-key");
    expect(b.statusCode).toBe(a.statusCode);
    expect(b.json()).toEqual(a.json());
    expect(w.events().filter((e) => e.type === "matches.run.locked")).toHaveLength(1);
  });

  test("race: two crew members press Lock at once; one takes it, the other is told", async () => {
    const run = await createRun(w);
    // Both run it in turn: the runner check is not what decides the race.
    await w.call("mika", "POST", `/api/matches/runs/${run.id}/runner`, {});
    const [a, b] = await Promise.all([
      take(run.id, "lock_and_start", "mika"),
      take(run.id, "lock_and_start", "mika"),
    ]);
    expect([a.statusCode, b.statusCode].sort()).toEqual([200, 409]);
    expect(errorCode(a.statusCode === 409 ? a : b)).toBe("step_done");
    expect(w.events().filter((e) => e.type === "matches.run.locked")).toHaveLength(1);
    const rounds = await pool.query(
      `SELECT count(*)::int AS n FROM matches_rounds WHERE run_id = $1`,
      [run.id],
    );
    expect(rounds.rows[0]).toEqual({ n: 1 });
  });

  test("race: two take-overs at once are taken one after the other", async () => {
    const run = await createRun(w);
    await w.call("mika", "POST", `/api/matches/runs/${run.id}/runner`, {});
    const over = (who: string) =>
      w.call(who, "POST", `/api/matches/runs/${run.id}/runner`, { take_over: true });
    const [a, b] = await Promise.all([over("sanna"), over("kalle")]);
    expect([a.statusCode, b.statusCode]).toEqual([200, 200]);
    const previous = [a, b].map((r) => (json(r).previous as { name: string }).name).sort();
    // One took it from Mika; the other from whoever took it first, never from Mika as well.
    expect(previous).toContain("Mika");
    expect(previous.filter((n) => n === "Mika")).toHaveLength(1);
    const last = (json(a).previous as { name: string }).name === "Mika" ? "Kalle" : "Sanna";
    expect(runOf(await w.call("mika", "GET", `/api/matches/runs/${run.id}`)).runner?.name).toBe(
      last,
    );
    expect(w.events().filter((e) => e.type === "matches.run.runner_changed")).toHaveLength(3);
  });

  test("race: two crew members with nobody running it press one step: one runs it", async () => {
    const run = await createRun(w);
    const [a, b] = await Promise.all([
      take(run.id, "move_to_lobby", "mika"),
      take(run.id, "move_to_lobby", "sanna"),
    ]);
    const codes = [a, b].map((r) => (r.statusCode === 200 ? "ok" : errorCode(r)));
    expect(codes.sort()).toEqual(["ok", "runner_elsewhere"]);
    expect(w.events().filter((e) => e.type === "matches.run.runner_changed")).toHaveLength(1);
  });

  test("events go out through the outbox in revision order, each with the run", async () => {
    const run = await createRun(w);
    await take(run.id, "move_to_lobby");
    await take(run.id, "lock_and_start");
    const revisions = w
      .events()
      .filter((e) => e.type.startsWith("matches.run.") && e.data.run !== undefined)
      .map((e) => (e.data.run as { revision: number }).revision);
    expect(revisions.length).toBeGreaterThan(3);
    expect([...revisions].sort((x, y) => x - y)).toEqual(revisions);
    expect(w.events().every((e) => e.tenant === "demo")).toBe(true);
  });

  test("reading needs matches.run.read; pressing needs matches.run.manage", async () => {
    const run = await createRun(w);
    expect((await w.call("p1", "GET", `/api/matches/runs/${run.id}`)).statusCode).toBe(403);
    expect((await w.call("reader", "GET", `/api/matches/runs/${run.id}`)).statusCode).toBe(200);
    expect((await take(run.id, "move_to_lobby", "reader")).statusCode).toBe(403);
    expect((await take(run.id, "move_to_lobby", "nobody")).statusCode).toBe(401);
  });
});
