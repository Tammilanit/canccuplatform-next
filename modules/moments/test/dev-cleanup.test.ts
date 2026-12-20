// The test-run cleanup's moments part (#1034; contracts/moments.md, Dev only): live story runs
// end before their rows go, live moments end through the engine, and the Demo Game Cup's stay.
import { ServiceIdentity } from "@lanstage/kit";
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import type { MomentRequest } from "../src/engine.js";
import { addZone } from "../src/store.js";
import { type AppWorld, SERVICE_KEY, appWorld } from "./app.js";
import { DATABASE_URL, T0, freshDatabase } from "./helpers.js";
import { TABLES } from "./story-kit.js";

let pool: pg.Pool;
let w: AppWorld;

const SCOPE = {
  tournament_id: "tn_test",
  session_ids: ["ts_test"],
  match_ids: ["tm_test"],
  event_ids: ["ev_test"],
  run_ids: [],
  user_ids: [],
  sim_user_ids: [],
  agenda_event_ids: [],
  agenda_item_ids: [],
  art_urls: [],
  override_ids: [],
};

const standings = (ref: string, title: string): MomentRequest => ({
  class: "tournament",
  template: "leaderboard",
  content: { title, rows: [] },
  origin: "rule",
  why: "rule: tournament.leaderboard.changed",
  dedupe_key: `standings:${ref}`,
  source: { module: "tournament", event_id: null, ref },
});

async function dev(path: "cleanup" | "residue", module = "tournament", on = w) {
  const caller = new ServiceIdentity({ module, key: SERVICE_KEY });
  const r = await on.app.inject({
    method: "POST",
    url: `/internal/moments/dev/${path}?tenant_id=demo`,
    headers: { host: "moments:8080", ...caller.headers("moments") },
    payload: SCOPE,
  });
  return { status: r.statusCode, body: r.json<Record<string, unknown>>() };
}

async function liveRun(id: string, source: string) {
  await w.tx("demo", (c) =>
    c.query(
      `INSERT INTO moments_story_runs (id, story_key, source, trigger_kind, t, facts, zones, status, why, started_at)
       VALUES ($1, 'champion_replay', $2, 'domain', $3, '{}', '{main}', 'live', 'rule', $3)`,
      [id, source, T0],
    ),
  );
}

const q = async (sql: string) => (await pool.query(sql)).rows as Record<string, unknown>[];

describe.skipIf(!DATABASE_URL)("the dev-only test-run cleanup", () => {
  beforeAll(async () => {
    pool = await freshDatabase();
  });
  afterAll(async () => {
    await pool.end();
  });
  beforeEach(async () => {
    await pool.query(`TRUNCATE ${TABLES}, moments_rule_retries`);
    w = await appWorld(pool, { devTools: true });
    await w.tx("demo", (c) => addZone(c, "main"));
  });

  test("refused outside dev (no such path) and for any caller but the tournament", async () => {
    const off = await appWorld(pool);
    expect((await dev("cleanup", "tournament", off)).status).toBe(404);
    expect((await dev("residue", "tournament", off)).status).toBe(404);
    expect((await dev("cleanup", "screen")).status).toBe(403);
  });

  test("live runs end before they go, live moments end, the Demo Game Cup's stay", async () => {
    await liveRun("sr_test", "match:tm_test");
    await liveRun("sr_round", "round:ts_test:2");
    await liveRun("sr_demo", "match:tm_demo");
    await w.tx("demo", (c) => w.engine.request(c, standings("tm_test", "Test Cup"), T0));
    await w.tx("demo", (c) => w.engine.request(c, standings("tm_demo", "Demo Game Cup"), T0));
    await pool.query(
      `INSERT INTO moments_sources (tenant_id, kind, ref, data, revision) VALUES
       ('demo', 'leaderboard', '', '{"tournament_id": "tn_test"}', 1),
       ('demo', 'session', 'ts_test', '{}', 1), ('demo', 'session', 'ts_demo', '{}', 1)`,
    );
    w.counters.claims.set("t:demo:moments:claim:ev_test", "x");
    w.counters.claims.set("t:demo:moments:claim:ev_demo", "x");
    expect((await dev("residue")).body.left).toMatchObject({ moments_story_runs: 2, moments: 1 });

    const r = await dev("cleanup");
    expect(r.status).toBe(200);
    expect(r.body.removed).toMatchObject({
      moments_story_runs: 2,
      moments: 1,
      moments_sources: 1,
      leaderboard_source: 1,
      claim_keys: 1,
    });
    expect(Array.isArray(r.body.override_ids)).toBe(true);
    expect(await q(`SELECT id, status FROM moments_story_runs`)).toEqual([
      { id: "sr_demo", status: "live" },
    ]);
    const left = await q(`SELECT source->>'ref' AS ref FROM moments`);
    expect(left).toEqual([{ ref: "tm_demo" }]);
    expect(await q(`SELECT kind, ref FROM moments_sources`)).toEqual([
      { kind: "session", ref: "ts_demo" },
    ]);
    const history = await q(`SELECT story_run_id, moment_id FROM moments_history`);
    expect(history.every((h) => h.story_run_id !== "sr_test")).toBe(true);
    expect([...w.counters.claims.keys()]).toEqual(["t:demo:moments:claim:ev_demo"]);
    expect((await dev("residue")).body.left).toEqual({});
    expect((await dev("cleanup")).body.removed).toEqual({});
  });

  test("a story round's moment, its source prefixed as the runner writes it, goes too", async () => {
    const round = (ref: string, key: string): MomentRequest => ({
      ...standings(ref, key),
      class: "storyboard",
      origin: "rule",
      dedupe_key: `story:${key}:1:0`,
      happening_run: key,
    });
    await w.tx("demo", (c) => w.engine.request(c, round("match:tm_test", "sr_a"), T0));
    await w.tx("demo", (c) => w.engine.request(c, round("round:ts_test:2", "sr_b"), T0));
    await w.tx("demo", (c) => w.engine.request(c, round("match:tm_demo", "sr_c"), T0));
    expect((await dev("residue")).body.left).toMatchObject({ moments: 2 });
    const r = await dev("cleanup");
    expect(r.body.removed).toMatchObject({ moments: 2 });
    expect((r.body.override_ids as string[]).length).toBeGreaterThan(0);
    expect(await q(`SELECT source->>'ref' AS ref FROM moments`)).toEqual([
      { ref: "match:tm_demo" },
    ]);
    expect((await dev("residue")).body.left).toEqual({});
  });

  test("a story's history rows name their run", async () => {
    await liveRun("sr_named", "match:tm_other");
    const before = await q(`SELECT count(*)::int AS n FROM moments_history`);
    // Ending through the crew's Stop writes the run's loop_ended row.
    await w.tx("demo", async (c) => {
      const { endRun } = await import("../src/story/runner.js");
      const { ensureStories, lockRun } = await import("../src/story/store.js");
      const doc = await ensureStories(c);
      const run = await lockRun(c, "sr_named");
      if (run === null) throw new Error("no run");
      const ctx = { c, engine: w.engine, now: T0, settings: doc.settings, event: doc.event };
      await endRun(ctx, run, { name: "Replay", finale: null } as never, "test", "stopped");
    });
    const rows = await q(`SELECT story_run_id FROM moments_history ORDER BY seq`);
    expect(rows.length).toBeGreaterThan((before[0] as { n: number }).n);
    expect(rows.at(-1)).toEqual({ story_run_id: "sr_named" });
  });
});
