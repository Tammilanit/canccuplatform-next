// The dev server's demo cup (O7, events/demo/tournament.yaml): made once in an event with no
// tournament, never over one made by hand.
import { fileURLToPath } from "node:url";
import { withTenant } from "@canccu/kit";
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { demoCup, seedDemoCup } from "../src/dev-seed.js";
import { DATABASE_URL, TRUNCATE, at, freshDatabase, json, world, type World } from "./helpers.js";

let pool: pg.Pool;
let w: World;
const DEMO = fileURLToPath(new URL("../../../events/demo", import.meta.url));

describe.skipIf(!DATABASE_URL)("the demo cup", () => {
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

  test("events/demo's cup: a one-match session, a bracket and the final, once", async () => {
    const cup = await demoCup(DEMO);
    const said = await withTenant("demo", () => seedDemoCup(w.deps, "demo", cup));
    expect(said).toEqual(["made Demo Game Cup with 3 sessions"]);
    const list = json(await w.call(null, "GET", "/api/tournament/sessions")).sessions as Record<
      string,
      unknown
    >[];
    expect(list.map((s) => [s.name, s.starts_at, s.is_final])).toEqual([
      ["Demo Game Warm-up", at(60).toISOString(), false],
      ["Demo Arena 2v2", at(150).toISOString(), false],
      ["Demo Racer Final", at(300).toISOString(), true],
    ]);
    expect(list[1]).toMatchObject({
      settings: { template: "double_elimination", team_size: 2, final_best_of: 3 },
    });
    expect(w.typed("tournament.session.added")).toHaveLength(3);
    const again = await withTenant("demo", () => seedDemoCup(w.deps, "demo", cup));
    expect(again).toEqual(["the event has a tournament: nothing changed"]);
    expect(w.matches.runs.size).toBe(3);
  });
});
