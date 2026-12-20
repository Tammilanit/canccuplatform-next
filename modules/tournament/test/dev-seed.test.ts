// The dev server's demo cup (O7, events/demo/tournament.yaml): made when the event has no Demo
// Game Cup, on today and tomorrow of the event's time zone; moved to the new days on a later run
// while nobody changed the cup by hand (#978), never over a change made so, but restored by
// `force`. Test cups live beside it (#1037): the seed neither reads nor touches them.
import { fileURLToPath } from "node:url";
import { withTenant } from "@lanstage/kit";
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { type Cup, demoCup, seedDemoCup } from "../src/dev-seed.js";
import {
  DATABASE_URL,
  TRUNCATE,
  at,
  freshDatabase,
  json,
  tick,
  world,
  type World,
} from "./helpers.js";

let pool: pg.Pool;
let w: World;
let cup: Cup;
const DEMO = fileURLToPath(new URL("../../../events/demo", import.meta.url));
// T0 (16:00Z) is 18:00 in Helsinki; 17:00 there is an hour before it.
const ZONE = "Europe/Helsinki";
const DAY = 24 * 60;

const seed = (force = false) =>
  withTenant("demo", () => seedDemoCup(w.deps, "demo", cup, ZONE, force));

type Row = Record<string, unknown>;

async function sessions(tournament?: string): Promise<Row[]> {
  const q = tournament === undefined ? "" : `?tournament_id=${tournament}`;
  return json(await w.call(null, "GET", `/api/tournament/sessions${q}`)).sessions as Row[];
}

async function tournaments(): Promise<Row[]> {
  return json(await w.call(null, "GET", "/api/tournament/tournaments")).tournaments as Row[];
}

/** A crew-made Test Cup with one session the lead has moved: crew actions in another cup. */
async function testCup(): Promise<{ id: string; session: string }> {
  const made = await w.call("lead", "POST", "/api/tournament/tournaments", { name: "Test Cup" });
  expect(made.statusCode).toBe(201);
  const id = (json(made).tournament as Row).id as string;
  const added = await w.call("lead", "POST", "/api/tournament/sessions", {
    tournament_id: id,
    game: { id: "g_demo", name: "Test Game" },
    starts_at: at(90).toISOString(),
    mode: "one_match",
  });
  expect(added.statusCode).toBe(201);
  const session = (json(added).session as Row).id as string;
  const moved = await w.call("lead", "PATCH", `/api/tournament/sessions/${session}`, {
    starts_at: at(100).toISOString(),
  });
  expect(moved.statusCode).toBe(200);
  return { id, session };
}

const HAND_MADE = "the demo cup was changed by hand: nothing changed";

describe.skipIf(!DATABASE_URL)("the demo cup", () => {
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

  test("events/demo's cup: a one-match session and a bracket today, the final tomorrow", async () => {
    expect(await seed()).toEqual(["made Demo Game Cup with 3 sessions"]);
    const list = await sessions();
    expect(list.map((s) => [s.name, s.starts_at, s.is_final])).toEqual([
      ["Demo Game Warm-up", at(-60).toISOString(), false],
      ["Demo Arena 2v2", at(30).toISOString(), false],
      ["Demo Racer Final", at(DAY - 360).toISOString(), true],
    ]);
    expect(list[1]).toMatchObject({
      settings: { template: "double_elimination", team_size: 2, final_best_of: 3 },
    });
    expect(w.typed("tournament.session.added")).toHaveLength(3);
  });

  test("a second run the same day changes nothing", async () => {
    await seed();
    const before = await sessions();
    w.now = at(5 * 60);
    expect(await seed()).toEqual(["the demo cup is on today: nothing changed"]);
    expect(await sessions()).toEqual(before);
    expect(w.matches.runs.size).toBe(3);
  });

  test("a later day moves the cup and its agenda sessions to it, past the schedule's steps", async () => {
    await seed();
    const old = await sessions();
    const tournament = old[0]?.tournament_id;
    // The schedule's own steps (sign-up closing, the lobby) are not changes by hand.
    w.now = at(DAY);
    await tick(w);
    expect(await seed()).toEqual(["moved Demo Game Cup's 3 sessions to today and tomorrow"]);
    const list = await sessions();
    expect(list.map((s) => [s.name, s.starts_at, s.tournament_id])).toEqual([
      ["Demo Game Warm-up", at(DAY - 60).toISOString(), tournament],
      ["Demo Arena 2v2", at(DAY + 30).toISOString(), tournament],
      ["Demo Racer Final", at(2 * DAY - 360).toISOString(), tournament],
    ]);
    // The agenda follows the events: the old sessions go, the new ones come.
    const removed = w.typed("tournament.session.removed").map((e) => e.data.session_id);
    expect(removed.sort()).toEqual(old.map((s) => s.id).sort());
    expect(w.typed("tournament.session.added")).toHaveLength(6);
    const cancelled = w.matches.calls.filter((c) => c.call === "cancel").map((c) => c.run);
    expect(cancelled.sort()).toEqual(old.map((s) => s.run_id).sort());
  });

  test("never over a cup changed by hand", async () => {
    await seed();
    const [first] = await sessions();
    const moved = await w.call("lead", "PATCH", `/api/tournament/sessions/${String(first?.id)}`, {
      starts_at: at(120).toISOString(),
    });
    expect(moved.statusCode).toBe(200);
    const before = await sessions();
    w.now = at(DAY);
    expect(await seed()).toEqual([HAND_MADE]);
    expect(await sessions()).toEqual(before);
  });

  test("a Test Cup's crew actions neither freeze the demo cup nor are touched by the seed", async () => {
    await seed();
    const demo = (await sessions())[0]?.tournament_id as string;
    const test = await testCup();
    const theirs = await sessions(test.id);
    w.now = at(DAY);
    expect(await seed()).toEqual(["moved Demo Game Cup's 3 sessions to today and tomorrow"]);
    expect((await sessions(demo)).map((s) => s.starts_at)).toEqual([
      at(DAY - 60).toISOString(),
      at(DAY + 30).toISOString(),
      at(2 * DAY - 360).toISOString(),
    ]);
    expect(await sessions(test.id)).toEqual(theirs);
    const removed = w.typed("tournament.session.removed").map((e) => e.data.session_id);
    expect(removed).not.toContain(test.session);
    expect(removed).toHaveLength(3);
  });

  test("a Test Cup made first: the demo cup is made beside it, not as the default", async () => {
    const test = await testCup();
    w.now = at(DAY);
    expect(await seed()).toEqual(["made Demo Game Cup with 3 sessions"]);
    const list = await tournaments();
    expect(list.map((t) => [t.name, t.is_default])).toEqual([
      ["Test Cup", true],
      ["Demo Game Cup", false],
    ]);
    expect(await sessions(test.id)).toHaveLength(1);
  });

  test("a Test Cup under way does not freeze the demo cup", async () => {
    await seed();
    const test = await testCup();
    await pool.query(`UPDATE tournament_sessions SET status = 'running' WHERE id = $1`, [
      test.session,
    ]);
    w.now = at(DAY);
    expect(await seed()).toEqual(["moved Demo Game Cup's 3 sessions to today and tomorrow"]);
  });

  test("force restores the demo cup over a crew change in it, and later runs move it again", async () => {
    await seed();
    const demo = (await tournaments())[0]?.id as string;
    const test = await testCup();
    const theirs = await sessions(test.id);
    const [first] = await sessions(demo);
    const moved = await w.call("lead", "PATCH", `/api/tournament/sessions/${String(first?.id)}`, {
      starts_at: at(120).toISOString(),
    });
    expect(moved.statusCode).toBe(200);
    const changed = await w.call("lead", "PATCH", `/api/tournament/tournaments/${demo}`, {
      settings: { final_size: 8 },
    });
    expect(changed.statusCode).toBe(200);
    expect(await seed()).toEqual([HAND_MADE]);

    // A session played to the end (finished, its run done) is removed without cancelling the run.
    const last = (await sessions(demo))[2] as Row;
    await withTenant("demo", () =>
      pool.query(`UPDATE tournament_sessions SET status = 'finished' WHERE id = $1`, [last.id]),
    );
    const done = w.matches.runs.get(last.run_id as string);
    if (done !== undefined) done.state = "done";

    expect(await seed(true)).toEqual(["restored Demo Game Cup with 3 sessions"]);
    expect((await sessions(demo)).map((s) => [s.name, s.starts_at])).toEqual([
      ["Demo Game Warm-up", at(-60).toISOString()],
      ["Demo Arena 2v2", at(30).toISOString()],
      ["Demo Racer Final", at(DAY - 360).toISOString()],
    ]);
    const restored = (await tournaments()).find((t) => t.id === demo);
    expect(restored?.settings).toMatchObject({ final_size: 4 });
    expect(await sessions(test.id)).toEqual(theirs);

    // The crew's change before the restore no longer freezes the cup.
    w.now = at(DAY);
    expect(await seed()).toEqual(["moved Demo Game Cup's 3 sessions to today and tomorrow"]);
  });
});
