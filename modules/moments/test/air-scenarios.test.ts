/**
 * Scenarios of the on-air clock across passes (#1368): each drives the airtime pass (air.ts) through
 * time with Screen's reports and checks what each zone is sent at each step. Each is named for the
 * review finding of #1366 it guards; a change to air.ts extends these. Condensed rounds:
 * air-scenarios-rounds.test.ts.
 */
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import type pg from "pg";
import { DATABASE_URL, freshDatabase, world } from "./helpers.js";
import { card, hot, scenario, stream } from "./air-scenario-kit.js";

const run = DATABASE_URL ? describe : describe.skip;

run("the on-air clock across passes (#1366)", () => {
  let pool: pg.Pool | undefined;
  let s: ReturnType<typeof scenario>;
  beforeEach(async () => {
    if (pool !== undefined) await pool.end();
    pool = await freshDatabase();
    s = scenario(world(pool));
    await s.zone("main");
  });
  afterAll(async () => {
    await pool?.end();
  });

  it("#791 air.ts:56: a moment waiting in the rail gets its full TTL on a zone added later", async () => {
    await s.request(0, "stream", stream);
    await s.request(1, "hot1", hot(1, 60));
    // It waits in main's rail: no clock runs there, and its end is its stale time.
    expect(s.screen("main")).toEqual([
      { id: "hot1.main", regions: ["rail"], from: 1, until: 1801, steps: null },
      { id: "stream.main", regions: ["full"], from: 0, until: null, steps: null },
    ]);
    await s.zone("side");
    await s.tick(300);
    expect(s.screen("side")).toEqual([
      { id: "hot1.side", regions: ["hero", "rail"], from: 300, until: 360, steps: null },
    ]);
    // Main still waits; it never takes main's stale time as its budget there either.
    expect(s.screen("main").map((o) => [o.id, o.regions])).toEqual([
      ["hot1.main", ["rail"]],
      ["stream.main", ["full"]],
    ]);
    await s.end(400, "stream");
    await s.tick(410);
    // The rail's override goes on into the hero (a `.changed` keeps `starts_at`), its clock from now.
    expect(s.screen("main")).toEqual([
      { id: "hot1.main", regions: ["hero", "rail"], from: 1, until: 470, steps: null },
    ]);
  });

  it("#791 air.ts:153: a moment joining a zone after it started gets its full TTL there", async () => {
    await s.request(0, "card", { ...card, zones: [] });
    await s.report(0, "main", { placed: ["card.main"] });
    await s.zone("side");
    await s.tick(30);
    expect(s.screen("side")).toEqual([
      { id: "card.side", regions: ["hero"], from: 30, until: 90, steps: null },
    ]);
    expect(s.screen("main")[0]?.until).toBe(60);
    // TTL is on-air time per zone: it leaves main at 60 and plays on side to its own end.
    await s.tick(60);
    expect(s.screen("main")).toEqual([]);
    expect(s.screen("side").map((o) => o.id)).toEqual(["card.side"]);
    await s.tick(89);
    expect(await s.ended("card")).toBeNull();
    await s.tick(90);
    expect(await s.ended("card")).toBe("expired");
  });

  it("#791 air.ts:153: a moment held back behind the hero gets its full TTL once it takes it", async () => {
    await s.request(0, "stream", stream);
    await s.request(5, "card", card);
    // A card has no rail: it is held back, nothing is sent.
    expect(s.screen("main").map((o) => o.id)).toEqual(["stream.main"]);
    await s.end(200, "stream");
    await s.tick(209);
    expect(s.screen("main")).toEqual([]);
    await s.tick(210);
    expect(s.screen("main")).toEqual([
      { id: "card.main", regions: ["hero"], from: 210, until: 270, steps: null },
    ]);
    await s.report(210, "main", { placed: ["card.main"] });
    await s.tick(269);
    expect(await s.ended("card")).toBeNull();
    await s.tick(270);
    expect(await s.ended("card")).toBe("expired");
    expect(s.screen("main")).toEqual([]);
  });

  it("#791 air.ts:200: a hero holder Screen hides has no end while paused and keeps the time it had left", async () => {
    await s.request(0, "card", { ...card, ttl_seconds: 120 });
    await s.report(0, "main", { placed: ["card.main"] });
    expect(s.screen("main")).toEqual([
      { id: "card.main", regions: ["hero"], from: 0, until: 120, steps: null },
    ]);
    await s.report(10, "main", { hidden: ["card.main"] });
    // Never its stale time: Screen would drop the claim at it while Moments holds the zone.
    expect(s.screen("main")).toEqual([
      { id: "card.main", regions: ["hero"], from: 0, until: null, steps: null },
    ]);
    await s.tick(1900);
    expect(await s.ended("card")).toBeNull();
    await s.report(2000, "main", { placed: ["card.main"] });
    expect(s.screen("main")).toEqual([
      { id: "card.main", regions: ["hero"], from: 0, until: 2110, steps: null },
    ]);
    await s.tick(2109);
    expect(await s.ended("card")).toBeNull();
    await s.tick(2110);
    expect(await s.ended("card")).toBe("expired");
  });

  it("#822 air.ts:43: a stepped-down moment's clock pauses and runs on Screen's reports", async () => {
    await s.request(0, "hot1", hot(1, 300));
    await s.report(0, "main", { placed: ["hot1.main"] });
    await s.tick(90);
    expect(s.screen("main")).toEqual([
      { id: "hot1.main", regions: ["rail"], from: 0, until: 300, steps: null },
    ]);
    await s.report(100, "main", { hidden: ["hot1.main"] });
    expect(s.screen("main")[0]?.until).toBeNull();
    await s.tick(1000);
    expect(await s.ended("hot1")).toBeNull();
    await s.report(1000, "main", { placed: ["hot1.main"] });
    expect(s.screen("main")[0]?.until).toBe(1200);
    await s.tick(1199);
    expect(await s.ended("hot1")).toBeNull();
    await s.tick(1200);
    expect(await s.ended("hot1")).toBe("expired");
  });

  it("#822 air.ts:43: a hero holder hidden past its floor steps down with its clock running", async () => {
    await s.request(0, "hot1", hot(1, 300));
    await s.report(0, "main", { placed: ["hot1.main"] });
    await s.report(95, "main", { hidden: ["hot1.main"] });
    // Hidden in the hero, it steps down; its clock must not stay stopped from the hero's pause.
    expect(s.screen("main")).toEqual([
      { id: "hot1.main", regions: ["rail"], from: 0, until: 300, steps: null },
    ]);
    await s.tick(300);
    expect(await s.ended("hot1")).toBe("expired");
  });

  it("D19 (#791 air.ts:132): a moment running across the deploy keeps its time and its screen", async () => {
    await s.request(0, "card", { ...card, ttl_seconds: 300 });
    await s.report(0, "main", { placed: ["card.main"] });
    await s.deploy(100);
    expect(s.screen("main").map((o) => [o.id, o.until])).toEqual([["card", 100]]);
    await s.tick(10);
    // The per-zone override starts before the old one ends, with the time the old one had left.
    expect(s.screen("main")).toEqual([
      { id: "card.main", regions: ["hero"], from: 10, until: 100, steps: null },
    ]);
    expect(s.sent("card")).toEqual(["ended"]);
    expect(s.sent("card.main").at(-1)).toBe("started");
    // Screen's placement moved to the new id: a report of it keeps the clock running.
    await s.report(11, "main", { placed: ["card.main"] });
    await s.tick(99);
    expect(await s.ended("card")).toBeNull();
    await s.tick(100);
    expect(await s.ended("card")).toBe("expired");
    expect(s.screen("main")).toEqual([]);
  });
});
