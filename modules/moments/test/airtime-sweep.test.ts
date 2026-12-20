/**
 * Airtime defects the old reviews left as follow-ups (#1339) on Postgres: a stale time raised for
 * moments already waiting, a step-down slot moved forward, and the rest of the sweep's pass edges.
 */
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import type pg from "pg";
import type { MomentRequest } from "../src/engine.js";
import { DEFAULT_ORDERS } from "../src/arbiter.js";
import { momentViews } from "../src/http.js";
import { applyClaims } from "../src/placements.js";
import { tickTenant } from "../src/tick.js";
import { lockMoment } from "../src/store.js";
import { DATABASE_URL, claims, freshDatabase, world } from "./helpers.js";
import type { World } from "./helpers.js";

const run = DATABASE_URL ? describe : describe.skip;

async function mustLock(c: Parameters<typeof lockMoment>[0], id: string) {
  const m = await lockMoment(c, id);
  if (m === null) throw new Error(`no moment ${id}`);
  return m;
}

const card: MomentRequest = {
  class: "finals",
  template: "winner_card",
  content: { title: "Demo Cup: champion", names: ["Demo Team"], points: 3, image_url: null },
  origin: "rule",
  rule_id: "finals_result",
  why: "rule: tournament.match.finished",
  regions: ["hero"],
  ttl_seconds: null,
  dedupe_key: "finals_result:m_1",
};
const hot = (n: number): MomentRequest => ({
  class: "hot_game",
  template: "hot_game",
  content: { game: { id: `g_${String(n)}`, name: `Game ${String(n)}` }, players: 10 + n },
  origin: "rule",
  rule_id: "hot_game",
  why: "rule: games.surge.started",
  regions: ["hero", "rail"],
  dedupe_key: `hot_game:g_${String(n)}`,
});

run("airtime follow-ups (#1339)", () => {
  let pool: pg.Pool | undefined;
  let w: World;
  beforeEach(async () => {
    if (pool !== undefined) await pool.end();
    pool = await freshDatabase();
    w = world(pool);
    await w.tx("demo", (c) => c.query(`INSERT INTO moments_zones (zone_key) VALUES ('main')`));
  });
  afterAll(async () => {
    await pool?.end();
  });

  const start = async (r: MomentRequest, s = 0) => {
    const a = await w.tx("demo", (c) => w.engine.request(c, r, w.at(s)));
    if (a.status === "refused") throw new Error("refused");
    return a.moment;
  };
  const report = (s: number, placed: [string, string][], unplaced: string[], hidden: string[]) =>
    w.tx("demo", (c) =>
      applyClaims(c, claims("main", placed, unplaced, hidden), w.at(s), w.engine),
    );
  const tick = (s: number) => w.tx("demo", (c) => tickTenant(c, w.engine, w.at(s)));
  const row = (id: string) => w.tx("demo", (c) => lockMoment(c, id));
  const airtime = (json: string) =>
    w.tx("demo", (c) =>
      c.query(
        `INSERT INTO moments_priorities (event_order, zone_orders, revision, airtime)
         VALUES ($1, '{}', 1, $2)
         ON CONFLICT (tenant_id) DO UPDATE SET airtime = EXCLUDED.airtime`,
        [DEFAULT_ORDERS.order, json],
      ),
    );

  it("a stale time raised while a moment waits reaches that moment", async () => {
    await start(card, 0);
    const h = await start(hot(1), 0);
    await airtime('{"stale_after_minutes": {"hot_game": 60}}');
    await tick(1800);
    expect((await row(h.id))?.ended_at).toBeNull();
    const [view] = await w.tx("demo", async (c) => momentViews(c, [await mustLock(c, h.id)]));
    expect(view?.patience_seconds).toBe(3600);
    await tick(3600);
    expect((await row(h.id))?.end_reason).toBe("stale");
  });

  it("a request's own patience still shortens its stale time", async () => {
    await start(card, 0);
    const h = await start({ ...hot(1), patience_seconds: 600 }, 0);
    await tick(600);
    expect((await row(h.id))?.end_reason).toBe("stale");
  });

  it("moves forward only a moment that waits, never one stepped down to a smaller box", async () => {
    const a = await start({ ...hot(1), ttl_seconds: 600 }, 0);
    const b = await start(hot(2), 0);
    await tick(91);
    const granted = await w.tx(
      "demo",
      async (c) =>
        (await c.query(`SELECT granted FROM moment_slots WHERE moment_id = $1`, [a.id])).rows[0]
          ?.granted,
    );
    expect(granted).toBe("down");
    const actor = { user_id: "u_1", name: "Demo crew" };
    const moved = await w.tx("demo", async (c) =>
      w.engine.forward(c, await mustLock(c, a.id), "main", actor, w.at(92)),
    );
    expect(moved).toBe(false);
    const rows = await w.tx("demo", (c) =>
      c.query(`SELECT 1 FROM moments_history WHERE action = 'moved'`),
    );
    expect(rows.rows).toHaveLength(0);
    expect((await row(b.id))?.ended_at).toBeNull();
  });

  it("a paused holder has no end of its own until its clock runs again", async () => {
    const c = await start({ ...card, ttl_seconds: 120 }, 0);
    await report(0, [[`${c.id}.main`, "hero"]], [], []);
    expect((await row(c.id))?.expires_at?.toISOString()).toBe(w.at(120).toISOString());
    await report(10, [], [], [`${c.id}.main`]);
    expect((await row(c.id))?.expires_at).toBeNull();
    await report(20, [[`${c.id}.main`, "hero"]], [], []);
    expect((await row(c.id))?.expires_at?.toISOString()).toBe(w.at(130).toISOString());
  });

  it("a moment taken off a zone while it keeps running names no person and no end of another", async () => {
    const a = await start({ ...hot(1), ttl_seconds: 600 }, 0);
    const b = await start(hot(2), 1);
    const c = await start(hot(3), 2);
    const rail = w
      .events("demo")
      .filter((e) => e.type === "moments.override.started")
      .map((e) => e.data.override as { id: string; regions: string[] })
      .find((o) => o.id.startsWith(b.id));
    expect(rail?.regions[0]).toBe("rail");
    const actor = { user_id: "u_1", name: "Demo crew" };
    await w.tx("demo", async (x) =>
      w.engine.forward(x, await mustLock(x, c.id), "main", actor, w.at(5)),
    );
    const ended = w
      .events("demo")
      .filter((e) => e.type === "moments.override.ended" && e.data.override_id === rail?.id);
    expect(ended.map((e) => [e.data.reason, e.data.actor_user_id])).toEqual([["cleared", null]]);
    expect((await row(a.id))?.ended_at).toBeNull();
    expect((await row(b.id))?.ended_at).toBeNull();
  });

  it("a report on a zone Moments does not know runs no pass there", async () => {
    const m = await start({ ...hot(1), zones: ["side"], ttl_seconds: 60 }, 0);
    await w.tx("demo", (c) =>
      applyClaims(c, claims("side", [], [`${m.id}.side`], []), w.at(1), w.engine),
    );
    const sent = w.events("demo").filter((e) => e.type.startsWith("moments.override."));
    expect(sent).toEqual([]);
    const air = await w.tx("demo", (c) => c.query(`SELECT zone_key FROM moments_zone_air`));
    expect(air.rows).toEqual([]);
  });

  it("a hero holder Screen keeps unplaced goes stale and frees the hero", async () => {
    const lost = await start({ ...card, regions: ["hero"], ttl_seconds: 120 }, 0);
    await report(1, [], [`${lost.id}.main`], []);
    await tick(1800);
    expect((await row(lost.id))?.end_reason).toBeNull();
    await tick(1801);
    expect((await row(lost.id))?.end_reason).toBe("stale");
    const next = await start(hot(1), 1801);
    await tick(1812);
    const hero = await w.tx("demo", (c) => c.query(`SELECT holder FROM moments_zone_air`));
    expect(hero.rows).toEqual([{ holder: next.id }]);
  });

  it("a hero holder placed and then hidden keeps the hero past its stale time", async () => {
    const held = await start({ ...card, regions: ["hero"], ttl_seconds: 120 }, 0);
    await report(1, [[`${held.id}.main`, "hero"]], [], []);
    await report(2, [], [], [`${held.id}.main`]);
    await tick(1900);
    expect((await row(held.id))?.ended_at).toBeNull();
  });

  it("a condensed round keeps the steps it was sent with when a moment inside it ends", async () => {
    await airtime('{"gap_seconds": 0}');
    const c = await start({ ...card, ttl_seconds: 60 }, 0);
    await report(0, [[`${c.id}.main`, "hero"]], [], []);
    const hots = [];
    for (const n of [1, 2, 3, 4, 5]) hots.push(await start(hot(n), n));
    await tick(60);
    const first = (hots[0] as { id: string }).id;
    const roundId = `${first}.main.2`;
    const sent = () =>
      w
        .events("demo")
        .filter((e) => (e.data.override as { id?: string } | undefined)?.id === roundId)
        .map((e) => e.data.override as { steps: { duration_ms: number }[]; starts_at: string });
    expect(sent().at(-1)?.steps).toHaveLength(5);
    const inside = (hots[2] as { id: string }).id;
    await w.tx("demo", async (x) =>
      w.engine.end(x, await mustLock(x, inside), "source_ended", null, w.at(70)),
    );
    const last = sent().at(-1);
    expect(last?.starts_at).toBe(w.at(60).toISOString());
    expect(last?.steps.map((s) => s.duration_ms)).toEqual([18000, 18000, 18000, 18000, 18000]);
    await tick(149);
    expect((await row(first))?.ended_at).toBeNull();
    await tick(150);
    expect((await row(first))?.end_reason).toBe("expired");
  });

  it("a condensed round draws a moment's renewed content while it runs", async () => {
    await airtime('{"gap_seconds": 0}');
    const c = await start({ ...card, ttl_seconds: 60 }, 0);
    await report(0, [[`${c.id}.main`, "hero"]], [], []);
    const hots = [];
    for (const n of [1, 2, 3, 4, 5]) hots.push(await start(hot(n), n));
    await tick(60);
    const roundId = `${(hots[0] as { id: string }).id}.main.2`;
    const players = () =>
      w
        .events("demo")
        .filter((e) => (e.data.override as { id?: string } | undefined)?.id === roundId)
        .map((e) => e.data.override as { steps: { content: { players: number } }[] })
        .at(-1)
        ?.steps.map((s) => s.content.players);
    expect(players()).toEqual([11, 12, 13, 14, 15]);
    await start({ ...hot(3), content: { game: { id: "g_3", name: "Game 3" }, players: 40 } }, 70);
    expect(players()).toEqual([11, 12, 40, 14, 15]);
  });
});
