/**
 * The demo feed's tournament half (#1493, O3; #1541; events/demo/live-feed.json,
 * scripts/demo-feed.mjs): its `tournament.leaderboard.changed` of an invented tournament reaches
 * the screens only through the standings moment, and its standings take the event's one
 * leaderboard source, as another tournament's always do (sources.ts, recordSource).
 */
import { readFile } from "node:fs/promises";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import type pg from "pg";
import type { Event } from "@lanstage/kit";
import { handleTenantEvent } from "../src/consumer.js";
import { DATABASE_URL, freshDatabase, world } from "./helpers.js";
import type { World } from "./helpers.js";
import { FIXTURES, event } from "./fixtures.js";

interface Feed {
  tenant: string;
  minutes: { tournament?: { type: string; data: Record<string, unknown> }[] }[];
}
const FEED = JSON.parse(
  await readFile(new URL("../../../events/demo/live-feed.json", import.meta.url), "utf8"),
) as Feed;
const BOARDS = FEED.minutes.flatMap((m) => m.tournament ?? []);

const run = DATABASE_URL ? describe : describe.skip;

run("the demo feed's standings", () => {
  let pool: pg.Pool | undefined;
  let w: World;
  beforeEach(async () => {
    if (pool !== undefined) await pool.end();
    pool = await freshDatabase();
    w = world(pool);
    await w.tx(FEED.tenant, (c) => c.query(`INSERT INTO moments_zones (zone_key) VALUES ('main')`));
  });
  afterAll(async () => {
    await pool?.end();
  });

  const deliver = (e: Event) =>
    w.tx(FEED.tenant, async () => {
      await handleTenantEvent(
        { db: w.db, engine: w.engine, flush: () => w.outbox.flush(), now: () => w.now },
        e,
      );
    });

  it("plays its standings on the screens and takes the event's leaderboard source", async () => {
    expect(BOARDS.length).toBeGreaterThan(0);
    expect(BOARDS.every((b) => b.type === "tournament.leaderboard.changed")).toBe(true);
    // The demo event's own tournament had standings before the replay.
    await deliver(FIXTURES.leaderboard(7));
    for (const b of BOARDS) await deliver(event(b.type, b.data));
    // The standings moment started, or changed in place with each newer leaderboard.
    const shown = w
      .events(FEED.tenant)
      .filter((e) => ["moments.override.started", "moments.override.changed"].includes(e.type))
      .map((e) => e.data.override as Record<string, unknown>)
      .filter((o) => o.template === "leaderboard");
    expect(shown.length).toBeGreaterThan(1);
    const last = BOARDS.at(-1)?.data as { tournament_id: string; top: { person: { name: string } }[] }; // prettier-ignore
    const names = (o: Record<string, unknown> | undefined) =>
      ((o?.content as { rows?: { name: string }[] } | undefined)?.rows ?? []).map((r) => r.name);
    expect(names(shown.at(-1))).toEqual(last.top.map((r) => r.person.name));
    const { rows } = await w.pool.query(
      `SELECT data->>'tournament_id' AS tournament FROM moments_sources WHERE kind = 'leaderboard'`,
    );
    expect(rows).toEqual([{ tournament: last.tournament_id }]);
  });
});
