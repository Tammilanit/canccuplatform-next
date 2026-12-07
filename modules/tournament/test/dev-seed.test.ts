// The dev server's demo cup (O7, events/demo/tournament.yaml): made in an event with no
// tournament, on today and tomorrow of the event's time zone; moved to the new days on a later
// run while nobody changed the event's tournaments by hand (#978), never over a change made so.
import { fileURLToPath } from "node:url";
import { withTenant } from "@canccu/kit";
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

const seed = () => withTenant("demo", () => seedDemoCup(w.deps, "demo", cup, ZONE));

async function sessions(): Promise<Record<string, unknown>[]> {
  return json(await w.call(null, "GET", "/api/tournament/sessions")).sessions as Record<
    string,
    unknown
  >[];
}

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
    expect(await seed()).toEqual(["the event's tournaments were changed by hand: nothing changed"]);
    expect(await sessions()).toEqual(before);
  });

  test("never over a tournament made by hand", async () => {
    const made = await w.call("lead", "POST", "/api/tournament/sessions", {
      game: { id: "g_demo", name: "Demo Game" },
      starts_at: at(90).toISOString(),
      mode: "one_match",
    });
    expect(made.statusCode).toBe(201);
    w.now = at(DAY);
    expect(await seed()).toEqual(["the event's tournaments were changed by hand: nothing changed"]);
    expect(await sessions()).toHaveLength(1);
  });
});
