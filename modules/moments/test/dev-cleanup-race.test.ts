// The test-run cleanup against the tick (#1168): the Test Cup's agenda item stays in moments'
// copy of the agenda until agenda's `agenda.item.removed` comes back through the stream, so a
// tick after the cleanup fired the item's story again (`fireOnce` no longer saw the deleted run)
// and the residue found the new run and its history. The cleanup drops the run's items from the
// copy, and a tick in flight never fires from a copy read before the cleanup. Domain events and
// crew takes wait out the cleanup, and start nothing afterwards for a source it removed.
import { ServiceIdentity } from "@lanstage/kit";
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { handleTenantEvent } from "../src/consumer.js";
import { agendaItems } from "../src/scene-store.js";
import { tickTenant } from "../src/tick.js";
import { holdStories } from "../src/story/store.js";
import { type AppWorld, SERVICE_KEY, appWorld } from "./app.js";
import { event } from "./fixtures.js";
import { DATABASE_URL, T0, freshDatabase } from "./helpers.js";
import { ITEM, TABLES, kit, story } from "./story-kit.js";

let pool: pg.Pool;
let w: AppWorld;

const SCOPE = {
  tournament_id: "tn_test",
  session_ids: ["ts_test"],
  match_ids: [],
  event_ids: [],
  run_ids: [],
  user_ids: [],
  sim_user_ids: [],
  agenda_event_ids: [],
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

// Starting soon's shape: an item trigger whose round comes before the item starts.
const SOON = story({
  key: "soon",
  triggers: [{ kind: "item", kinds: ["tournament"], item_id: null, anchor: "start" }],
  rounds: { mode: "offsets", offsets_minutes: [-5] },
});
const at5 = new Date(T0.getTime() + 5 * 60_000).toISOString();
const TEST_ITEM = { ...ITEM, id: "ai_test", title: "Test Cup xyz", starts_at: at5 };
const DEMO_ITEM = { ...ITEM, id: "it_demo", starts_at: at5 };
// A domain trigger on the Test Cup's session, and one fired by hand.
const OPENED = story({
  key: "opened",
  triggers: [{ kind: "domain", type: "tournament.registration.opened", final_only: false }],
});
const TAKE = story({ key: "take" });
const opened = (id: string) =>
  event("tournament.registration.opened", {
    session: { id, name: "Heat", game: { id: "g_1", name: "Demo Game" } },
  });
const deliver = (id: string) =>
  w.tx("demo", () =>
    handleTenantEvent(
      { db: w.db, engine: w.engine, flush: () => w.outbox.flush(), now: () => w.now },
      opened(id),
    ),
  );

const sources = async () =>
  (await pool.query(`SELECT source FROM moments_story_runs ORDER BY source`)).rows.map(
    (r: { source: string }) => r.source,
  );

/**
 * A transaction held open until `release` is called, after `fn` ran in it. A fault in `fn` rejects
 * `ready` too, so a regression fails the test at once instead of hanging it with a transaction open.
 */
function heldTx(fn: Parameters<AppWorld["tx"]>[1]) {
  let release = () => {};
  const gate = new Promise<void>((r) => (release = r));
  let started = () => {};
  const ran = new Promise<void>((r) => (started = r));
  const done = w.tx("demo", async (c) => {
    await fn(c);
    started();
    await gate;
  });
  const ready = Promise.race([ran, done.then(() => undefined)]);
  return { ready, release, done };
}

const pending = async (p: Promise<unknown>, ms = 300) =>
  Promise.race([
    p.then(() => false),
    new Promise((r) => {
      setTimeout(() => {
        r(true);
      }, ms);
    }),
  ]);

describe.skipIf(!DATABASE_URL)("the test-run cleanup against the tick", () => {
  beforeAll(async () => {
    pool = await freshDatabase();
  });
  afterAll(async () => {
    await pool.end();
  });
  beforeEach(async () => {
    await pool.query(`TRUNCATE ${TABLES}, moments_rule_retries`);
    w = await appWorld(pool, { devTools: true });
    const k = kit(w);
    await k.setup([SOON, OPENED, TAKE]);
    await k.agenda([TEST_ITEM, DEMO_ITEM]);
  });

  test("a tick after the cleanup does not fire the Test Cup's item again", async () => {
    const k = kit(w);
    await k.tick(T0);
    expect(await sources()).toEqual(["item:ai_test", "item:it_demo"]);
    w.now = w.at(1);
    const r = await dev("cleanup");
    expect(r.status).toBe(200);
    expect(r.body.removed).toMatchObject({ moments_story_runs: 1, agenda_items: 1 });
    // agenda's `agenda.item.removed` has not come back yet: the next ticks find the copy as left.
    await k.run(2, 4);
    expect(await sources()).toEqual(["item:it_demo"]);
    expect((await k.tx((c) => agendaItems(c))).map((i) => i.id)).toEqual(["it_demo"]);
    expect((await dev("residue")).body.left).toEqual({});
  });

  test("a tick while the cleanup holds the event's stories fires none of them", async () => {
    const k = kit(w);
    const held = heldTx((c) => holdStories(c));
    await held.ready;
    try {
      await k.tick(T0);
      expect(await sources()).toEqual([]);
    } finally {
      held.release();
      await held.done;
    }
    await k.tick(w.at(1));
    expect(await sources()).toEqual(["item:ai_test", "item:it_demo"]);
  });

  test("the cleanup waits for a tick in flight, whose agenda read came before it", async () => {
    // The tick read the copy with the item in it; were the cleanup to go on meanwhile, the
    // tick's fire would come after its delete.
    const tick = heldTx((c) => tickTenant(c, w.engine, T0));
    await tick.ready;
    w.now = w.at(1);
    const cleanup = dev("cleanup");
    try {
      expect(await pending(cleanup)).toBe(true);
    } finally {
      tick.release();
      await tick.done;
    }
    expect((await cleanup).status).toBe(200);
    await kit(w).run(2, 3);
    expect(await sources()).toEqual(["item:it_demo"]);
    expect((await dev("residue")).body.left).toEqual({});
  });

  test("a domain event while the cleanup holds the stories waits for it", async () => {
    const held = heldTx((c) => holdStories(c));
    await held.ready;
    const handled = deliver("ts_other");
    try {
      expect(await pending(handled)).toBe(true);
    } finally {
      held.release();
      await held.done;
    }
    await handled;
    expect(await sources()).toEqual(["session:ts_other"]);
  });

  test("a crew take while the cleanup holds the stories waits for it", async () => {
    const held = heldTx((c) => holdStories(c));
    await held.ready;
    const taken = w.call("crew", "POST", "/api/moments/storyboards/take/take", {});
    try {
      expect(await pending(taken)).toBe(true);
    } finally {
      held.release();
      await held.done;
    }
    expect((await taken).statusCode).toBe(201);
  });

  test("a domain event of the run's session after the cleanup starts no run of it", async () => {
    // It waited out the cleanup, or reached moments after it: either way its run would outlive
    // the delete.
    expect((await dev("cleanup")).status).toBe(200);
    await deliver("ts_test");
    await deliver("ts_other");
    expect(await sources()).toEqual(["session:ts_other"]);
    const left = (await dev("residue")).body.left as Record<string, number>;
    expect([left.moments_story_runs, left.moments_history, left.moments_story_marks]).toEqual([
      undefined,
      undefined,
      undefined,
    ]);
  });
});
