/**
 * Scenarios of condensed rounds across passes (#1368, rule 6): a long queue of routine moments
 * plays as one round in the hero, and keeps its steps and its end while the moments inside it end
 * one by one. Each is named for the review finding of #1366 it guards; a change to air.ts extends
 * these. The on-air clock: air-scenarios.test.ts.
 */
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import type pg from "pg";
import { DATABASE_URL, freshDatabase, world } from "./helpers.js";
import { card, hot, scenario } from "./air-scenario-kit.js";

const run = DATABASE_URL ? describe : describe.skip;

run("condensed rounds across passes (#1366)", () => {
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

  /** A card in the hero until 60, and `n` hot games queued behind it, `hot1` in the rail. */
  const queue = async (n: number) => {
    await s.request(0, "card", card);
    await s.report(0, "main", { placed: ["card.main"] });
    for (let i = 1; i <= n; i += 1) await s.request(i, `hot${String(i)}`, hot(i));
    expect(s.screen("main").map((o) => [o.id, o.regions])).toEqual([
      ["card.main", ["hero"]],
      ["hot1.main", ["rail"]],
    ]);
  };

  it("#791 air.ts:143: the hero changing hands in a pass that also ends something still condenses", async () => {
    await s.airtime('{"gap_seconds": 0}');
    await queue(5);
    await s.tick(60);
    expect(await s.ended("card")).toBe("expired");
    expect(s.screen("main")).toEqual([
      {
        id: "hot1.main.2",
        regions: ["hero", "rail"],
        from: 60,
        until: 150,
        steps: [18, 18, 18, 18, 18],
      },
    ]);
    await s.tick(149);
    expect(await s.ended("hot5")).toBeNull();
    await s.tick(150);
    for (const n of [1, 2, 3, 4, 5]) expect(await s.ended(`hot${String(n)}`)).toBe("expired");
    expect(s.screen("main")).toEqual([]);
  });

  it("#791 air.ts:280: a round whose holder waited in the rail plays every step from its start", async () => {
    await queue(5);
    await s.tick(60);
    // The gap: the holder still waits in the rail, its clock stopped.
    expect(s.screen("main").map((o) => [o.id, o.regions])).toEqual([["hot1.main", ["rail"]]]);
    await s.tick(70);
    // A new override, so Screen plays the round's steps from now, not from the rail's start.
    expect(s.sent("hot1.main")).toEqual(["started", "ended"]);
    expect(s.screen("main")).toEqual([
      {
        id: "hot1.main.2",
        regions: ["hero", "rail"],
        from: 70,
        until: 160,
        steps: [18, 18, 18, 18, 18],
      },
    ]);
  });

  it("#791 air.ts:155: a moment inside the round ends: the round keeps its steps and its end", async () => {
    await queue(5);
    await s.tick(70);
    const round = s.screen("main");
    await s.end(80, "hot3");
    await s.tick(81);
    // Remade from the moments still inside, the steps would run longer and the card would jump.
    expect(s.screen("main")).toEqual(round);
    expect(s.sent("hot1.main.2")).toEqual(["started"]);
    await s.tick(159);
    expect(await s.ended("hot1")).toBeNull();
    await s.tick(160);
    for (const n of [1, 2, 4, 5]) expect(await s.ended(`hot${String(n)}`)).toBe("expired");
  });

  it("#1357 air.ts:315: the last moment inside the round ends: the holder keeps the round as sent", async () => {
    await queue(4);
    await s.tick(70);
    const round = [
      {
        id: "hot1.main.2",
        regions: ["hero", "rail"],
        from: 70,
        until: 160,
        steps: [22.5, 22.5, 22.5, 22.5],
      },
    ];
    expect(s.screen("main")).toEqual(round);
    await s.end(80, "hot2");
    await s.end(90, "hot3");
    expect(s.screen("main")).toEqual(round);
    // `condensedSteps` has no moment inside now: the steps must not fall back to the holder's own.
    await s.end(100, "hot4");
    expect(s.screen("main")).toEqual(round);
    expect(s.sent("hot1.main.2")).toEqual(["started"]);
    await s.tick(159);
    expect(await s.ended("hot1")).toBeNull();
    await s.tick(160);
    expect(await s.ended("hot1")).toBe("expired");
  });

  it("#1357 air.ts:315: a round left with its holder alone keeps the hero until the round ends", async () => {
    // Steps at their 8 s minimum: eight of them last 64 s, longer than the 60 s floor.
    await s.airtime('{"min_on_air_seconds": 60}');
    await queue(8);
    await s.tick(70);
    const round = s.screen("main");
    expect(round.map((o) => [o.id, o.until, o.steps?.length])).toEqual([["hot1.main.2", 134, 8]]);
    for (let i = 2; i <= 8; i += 1) await s.end(70 + i, `hot${String(i)}`);
    // Past the floor its round still plays: no step down into the rail mid-round.
    await s.tick(131);
    expect(s.screen("main")).toEqual(round);
    await s.tick(134);
    expect(await s.ended("hot1")).toBe("expired");
  });
});
