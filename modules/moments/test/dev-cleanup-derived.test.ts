// The test-run cleanup's derived rows (#1084): what a Test Cup makes in moments that carries no
// session or match id. A Warm-up's agenda item starts a story, a reveal changes the standings,
// and the residue finds by the text what the delete's own filters would miss; the tick does not
// make the item's story again before agenda's removal reaches moments (#1163, #1172).
import { ServiceIdentity } from "@lanstage/kit";
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import type { MomentRequest } from "../src/engine.js";
import { recordSource } from "../src/sources.js";
import { addZone } from "../src/store.js";
import { type AppWorld, SERVICE_KEY, appWorld } from "./app.js";
import { event } from "./fixtures.js";
import { DATABASE_URL, T0, freshDatabase } from "./helpers.js";
import { ITEM, TABLES, kit, story } from "./story-kit.js";

let pool: pg.Pool;
let w: AppWorld;

const SCOPE = {
  tournament_id: "tn_test",
  session_ids: ["ts_test"],
  match_ids: ["tm_test"],
  event_ids: ["ev_board"],
  run_ids: [],
  user_ids: ["sim-run1-1", "u_real"],
  sim_user_ids: ["sim-run1-1"],
  agenda_event_ids: ["ev_item"],
  agenda_item_ids: ["ai_test"],
  art_urls: [],
  override_ids: [],
};

async function dev(path: "cleanup" | "residue") {
  const caller = new ServiceIdentity({ module: "tournament", key: SERVICE_KEY });
  const r = await w.app.inject({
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
       VALUES ($1, 'warm_up', $2, 'item', $3, '{}', '{main}', 'live', 'rule', $3)`,
      [id, source, T0],
    ),
  );
}

const moment = (o: Partial<MomentRequest> & { key: string }): MomentRequest => ({
  class: "storyboard",
  template: "title_card",
  content: { title: o.key },
  origin: "rule",
  why: "test",
  dedupe_key: o.key,
  source: { module: "moments", event_id: null, ref: null },
  ...o,
});

const board = (tournament: string | undefined, person: string, version: number) =>
  event("tournament.leaderboard.changed", {
    ...(tournament === undefined ? {} : { tournament_id: tournament }),
    leaderboard_version: version,
    top: [{ rank: 1, person: { id: person, name: person }, points: 3, is_finalist: false }],
  });

const q = async (sql: string) => (await pool.query(sql)).rows as Record<string, unknown>[];

describe.skipIf(!DATABASE_URL)("the test-run cleanup's derived rows", () => {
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

  test("a story of the Warm-up's agenda item goes with its rounds; the demo item's stays", async () => {
    await liveRun("sr_item", "item:ai_test");
    await liveRun("sr_demo", "item:ai_demo");
    const round = (run: string, n: number, ref: string) =>
      moment({ key: `story:${run}:${String(n)}:0`, source: { module: "moments", event_id: null, ref } }); // prettier-ignore
    await w.tx("demo", (c) => w.engine.request(c, round("sr_item", 0, "item:ai_test"), T0));
    // A later round of the same run, whatever its source says, is the run's.
    await w.tx("demo", (c) => w.engine.request(c, round("sr_item", 1, "clock:x"), T0));
    await w.tx("demo", (c) => w.engine.request(c, round("sr_demo", 0, "item:ai_demo"), T0));

    const r = await dev("cleanup");
    expect(r.status).toBe(200);
    expect(r.body.removed).toMatchObject({ moments_story_runs: 1, moments: 2 });
    // The second round waits behind the first, so only the first has an override on air.
    expect((r.body.override_ids as string[]).length).toBe(1);
    expect(await q(`SELECT id FROM moments_story_runs`)).toEqual([{ id: "sr_demo" }]);
    expect(await q(`SELECT dedupe_key FROM moments`)).toEqual([{ dedupe_key: "story:sr_demo:0:0" }]); // prettier-ignore
    expect((await dev("residue")).body.left).toEqual({});
  });

  // #1163, the tournament smoke's `moments.moments_story_runs: 1`: the cleanup took the item's
  // run, and the tick, finding the item still in moments' run of show and no run for it, fired
  // the story again. The cleanup now drops the item from that copy too (#1172).
  test("the tick does not fire the item's story again before agenda's removal comes back", async () => {
    const k = kit(w);
    const s = story({
      key: "warm_up",
      triggers: [{ kind: "item", kinds: [], item_id: "ai_test", anchor: "start" }],
    });
    await k.setup([s], {}, []);
    await k.agenda([{ ...ITEM, id: "ai_test", starts_at: T0.toISOString() }]);
    const runs = () => q(`SELECT source FROM moments_story_runs`);
    await k.tick(w.at(1));
    expect(await runs()).toEqual([{ source: "item:ai_test" }]);
    expect((await dev("cleanup")).body.removed).toMatchObject({
      moments_story_runs: 1,
      agenda_items: 1,
    });
    expect(await runs()).toEqual([]);
    // The cleanup dropped the item from moments' copy of the run of show (#1168).
    await k.tick(w.at(2));
    expect(await runs()).toEqual([]);
    expect((await dev("residue")).body.left).toEqual({});
    // Agenda's cleanup removed the item; moments read the agenda again on its event.
    await k.agenda([], 2);
    await k.tick(w.at(3));
    expect(await runs()).toEqual([]);
    expect((await dev("cleanup")).body.removed).toEqual({});
  });

  test("the Test Cup's leaderboard moment goes by its event; the demo cup's stays", async () => {
    const standings = (eventId: string) =>
      moment({
        key: `standings:${eventId}`,
        class: "tournament",
        template: "leaderboard",
        source: { module: "tournament", event_id: eventId, ref: null },
      });
    await w.tx("demo", (c) => w.engine.request(c, standings("ev_board"), T0));
    await w.tx("demo", (c) => w.engine.request(c, standings("ev_demo"), T0));
    const r = await dev("cleanup");
    expect(r.body.removed).toMatchObject({ moments: 1 });
    expect((r.body.override_ids as string[]).length).toBe(1);
    expect(await q(`SELECT source->>'event_id' AS e FROM moments`)).toEqual([{ e: "ev_demo" }]);
  });

  test("the leaderboard keeps its tournament, and a Test Cup's always replaces another's", async () => {
    await w.tx("demo", (c) => recordSource(c, board("tn_demo", "u_real", 7)));
    await w.tx("demo", (c) => recordSource(c, board("tn_test", "sim-run1-1", 1)));
    const [row] = await q(`SELECT data->>'tournament_id' AS t, revision FROM moments_sources`);
    expect(row).toEqual({ t: "tn_test", revision: "1" });
    // Within one tournament an older version still changes nothing.
    await w.tx("demo", (c) => recordSource(c, board("tn_test", "sim-run1-1", 2)));
    await w.tx("demo", (c) => recordSource(c, board("tn_test", "u_real", 1)));
    expect(await q(`SELECT revision FROM moments_sources`)).toEqual([{ revision: "2" }]);

    const r = await dev("cleanup");
    expect(r.body.removed).toMatchObject({ leaderboard_source: 1 });
    expect(await q(`SELECT 1 FROM moments_sources`)).toEqual([]);
    expect((await dev("residue")).body.left).toEqual({});
    // Nothing of the run's is left: a second cleanup removes nothing, and no restore is asked.
    expect((await dev("cleanup")).body.removed).toEqual({});
  });

  test("a leaderboard kept before it named its tournament goes by its simulated people", async () => {
    await w.tx("demo", (c) => recordSource(c, board(undefined, "sim-run1-1", 3)));
    await pool.query(`UPDATE moments_sources SET data = data - 'tournament_id'`);
    expect((await dev("cleanup")).body.removed).toMatchObject({ leaderboard_source: 1 });
    await w.tx("demo", (c) => recordSource(c, board("tn_demo", "u_real", 1)));
    expect((await dev("cleanup")).body.removed).toEqual({});
    expect(await q(`SELECT data->>'tournament_id' AS t FROM moments_sources`)).toEqual([{ t: "tn_demo" }]); // prettier-ignore
  });

  test("the residue finds by the text what the delete's filters miss", async () => {
    // A moment with no ref, event or run of the Test Cup's, but naming its session in its content.
    await w.tx("demo", (c) =>
      w.engine.request(c, moment({ key: "odd", content: { title: "x", session: "ts_test" } }), T0),
    );
    await pool.query(
      `INSERT INTO moments_sources (tenant_id, kind, ref, data, revision)
       VALUES ('demo', 'other', 'x', '{"people": ["sim-run1-1"]}', 1)`,
    );
    expect((await dev("cleanup")).body.removed).toEqual({});
    expect((await dev("residue")).body.left).toEqual({ moments: 1, moments_sources: 1 });
  });
});
