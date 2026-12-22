/**
 * Food as hero moments (#787 D8, sheet 02): the `pizza` rule's order open, last call and on the
 * way, each in the hero first, then the food box, then the ticker, one at a time and each covering
 * the food box, so no other box repeats it (D7).
 */
import { afterAll, beforeEach, expect, it } from "vitest";
import type pg from "pg";
import type { Event } from "@lanstage/kit";
import { handleTenantEvent } from "../src/consumer.js";
import { tickTenant } from "../src/tick.js";
import { DATABASE_URL, freshDatabase, world } from "./helpers.js";
import type { World } from "./helpers.js";
import { event } from "./fixtures.js";

const run = DATABASE_URL ? it : it.skip;

const order = (state: string, over: Record<string, unknown> = {}) => ({
  id: "po_7",
  seq: 7,
  state,
  pizzeria: { id: "pz_1", name: "Demo Pizzeria" },
  target_at: "2026-01-01T18:30:00Z",
  closes_at: "2026-01-01T18:30:00Z",
  estimate_at: null,
  holder: { user_id: "u_1", name: "Demo Player" },
  pizza_count: 9,
  people_count: 6,
  revision: 3,
  ...over,
});
const at = "2026-01-01T18:18:00Z";
const opened = () =>
  event("pizza.order.opened", { order: order("open"), actor_user_id: "u_1" }, at);
const closing = () =>
  event("pizza.order.closing", { order: order("open"), closes_at: "2026-01-01T18:30:00Z" }, at);
const closed = () =>
  event("pizza.order.closed", { order: order("closed"), actor_user_id: null }, at);
const placed = (estimate = "2026-01-01T18:52:00Z") =>
  event(
    "pizza.order.placed",
    { order: order("placed", { estimate_at: estimate }), actor_user_id: "u_1" },
    at,
  );
const changed = () =>
  event(
    "pizza.order.changed",
    {
      order: order("placed", { estimate_at: "2026-01-01T19:05:00Z" }),
      changed: ["estimate_at"],
      actor_user_id: "u_1",
    },
    at,
  );
const arrived = () =>
  event("pizza.order.arrived", { order: order("arrived"), user_ids: ["u_1"], people: [] }, at);
const cancelled = () =>
  event("pizza.order.cancelled", { order: order("cancelled"), reason: "cancelled", user_ids: [], people: [], actor_user_id: "u_1" }, at); // prettier-ignore

let pool: pg.Pool | undefined;
let w: World;
beforeEach(async () => {
  if (pool !== undefined) await pool.end();
  pool = await freshDatabase();
  w = world(pool);
  w.now = new Date(at);
  await w.tx("demo", (c) => c.query(`INSERT INTO moments_zones (zone_key) VALUES ('main')`));
});
afterAll(async () => {
  await pool?.end();
});

const deliver = (e: Event) =>
  w.tx("demo", async () => {
    await handleTenantEvent(
      { db: w.db, engine: w.engine, flush: () => w.outbox.flush(), now: () => w.now },
      e,
    );
  });
const overrides = () =>
  w
    .events("demo")
    .filter((e) => e.type.startsWith("moments.override."))
    .map((e): Record<string, unknown> => ({
      type: e.type,
      reason: e.data.reason,
      ...(e.data.override as Record<string, unknown>),
    }));
/** The evening moves on: the hero's floor and the gap between holders pass (#777, D7). */
const later = async (seconds: number) => {
  // Every 30 s, as the tick passes every zone each second.
  for (let t = 30; t <= seconds; t += 30) {
    w.now = new Date(w.now.getTime() + 30_000);
    await w.tx("demo", (c) => tickTenant(c, w.engine, w.now));
  }
};
const running = () =>
  w.tx("demo", async (c) =>
    Number((await c.query(`SELECT count(*) AS n FROM moments WHERE ended_at IS NULL`)).rows[0]?.n),
  );
const titled = (title: string) =>
  overrides().filter((o) => (o.content as { title?: string } | undefined)?.title === title);

run(
  "puts an open order in the hero with its words and the food box covered, until it closes",
  async () => {
    await deliver(opened());
    const [open] = titled("Pizza order open");
    expect(open).toMatchObject({
      type: "moments.override.started",
      template: "pizza_placed",
      regions: ["hero", "venue_rail", "ticker"],
      covers: ["food_status"],
      content: {
        state: "open",
        seq: 7,
        pizzeria_name: "Demo Pizzeria",
        closes_at: "2026-01-01T18:30:00Z",
      },
    });
    // It holds until the close: its time on the screens is the order's own.
    expect(Date.parse(open?.expires_at as string)).toBeGreaterThanOrEqual(
      Date.parse("2026-01-01T18:30:00Z"),
    );
    await deliver(closed());
    expect(overrides().at(-1)).toMatchObject({
      type: "moments.override.ended",
      reason: "source_ended",
    });
  },
);

run("gives the last call its own hero moment and sound, in place of the open order's", async () => {
  await deliver(opened());
  // Minutes later: the open order has stepped down to the food box.
  await later(420);
  await deliver(closing());
  const ended = overrides().filter((o) => o.type === "moments.override.ended");
  expect(ended).toHaveLength(1);
  const [last] = titled("Last call");
  expect(last).toMatchObject({
    type: "moments.override.started",
    template: "pizza_placed",
    // The rule's regions: Screen gives it the takeover arc by its stage (#1184, decision 2).
    regions: ["hero", "venue_rail", "ticker"],
    content: { stage: "last_call" },
    covers: ["food_status"],
  });
  await deliver(closed());
  expect(overrides().filter((o) => o.type === "moments.override.ended")).toHaveLength(2);
  const cues = w
    .events("demo")
    .filter((e) => e.type === "moments.sound.played")
    .map((e) => (e.data.sound as { cue: string }).cue);
  expect(cues).toEqual(["pizza.open", "pizza.last_call"]);
});

run(
  "counts down to the estimate while on the way, updated in place, and leaves for Pizza is here",
  async () => {
    await deliver(placed());
    const [way] = titled("On the way");
    expect(way).toMatchObject({
      type: "moments.override.started",
      regions: ["hero", "venue_rail", "ticker"],
      covers: ["food_status"],
      content: { state: "placed", estimate_at: "2026-01-01T18:52:00Z" },
    });
    await deliver(changed());
    expect(overrides().at(-1)).toMatchObject({
      type: "moments.override.changed",
      content: { title: "On the way", estimate_at: "2026-01-01T19:05:00Z" },
    });
    await deliver(arrived());
    // A full-screen claimant, it takes the hero after the breathing gap (#1184; no rail to wait in).
    await later(30);
    const here = overrides().find((o) => o.template === "announcement");
    expect(here).toMatchObject({ covers: ["food_status"], content: { title: "Pizza is here" } });
    expect(overrides().filter((o) => o.type === "moments.override.ended")).toHaveLength(1);
  },
);

run("keeps On the way the pizza rule's minutes past its estimate (#1485)", async () => {
  const running = (sql: string) =>
    w.tx("demo", async (c) => {
      const { rows } = await c.query(sql);
      return Number(rows[0]?.n);
    });
  const ttl = () =>
    running(
      `SELECT ttl_seconds AS n FROM moments WHERE dedupe_key = 'pizza:po_7' AND ended_at IS NULL`,
    );
  // A renewal stretches the on-air budget of the zone's slot, never the stored TTL.
  const budget = () =>
    running(
      `SELECT s.budget_ms / 1000 AS n FROM moment_slots s JOIN moments m ON m.id = s.moment_id
       WHERE m.dedupe_key = 'pizza:po_7' AND m.ended_at IS NULL`,
    );
  // 18:18 to the estimate 18:52 is 34 minutes; the default 15 past it make 49.
  await deliver(placed());
  expect(await ttl()).toBe(49 * 60);
  await w.tx("demo", (c) =>
    c.query(
      `INSERT INTO moments_rules (rule_id, settings, revision) VALUES ('pizza', '{"late_minutes": 40}', 1)`,
    ),
  );
  await deliver(changed());
  // The new estimate 19:05 is 47 minutes away, and 40 more.
  expect(await budget()).toBe(87 * 60);
  await deliver(cancelled());
  // A bad stored value reads as the default: 19:18 is an hour away, and 15 more.
  await w.tx("demo", (c) => c.query(`UPDATE moments_rules SET settings = '{"late_minutes": -1}'`));
  await deliver(placed("2026-01-01T19:18:00Z"));
  expect(await ttl()).toBe(75 * 60);
});

run("moves the last call with a close moved later, as no second last call comes", async () => {
  await deliver(opened());
  await later(420);
  await deliver(closing());
  const moved = event(
    "pizza.order.changed",
    { order: order("open", { closes_at: "2026-01-01T19:00:00Z" }), changed: ["closes_at"], actor_user_id: "u_1" }, // prettier-ignore
    at,
  );
  await deliver(moved);
  const last = titled("Last call").at(-1);
  expect(last).toMatchObject({ content: { closes_at: "2026-01-01T19:00:00Z" } });
  expect(Date.parse(last?.expires_at as string)).toBeGreaterThanOrEqual(
    Date.parse("2026-01-01T19:00:00Z"),
  );
  expect(await running()).toBe(1);
});

run("shows a reopened order as open again, until its close", async () => {
  await deliver(opened());
  await deliver(closed());
  expect(await running()).toBe(0);
  const reopened = event(
    "pizza.order.reopened",
    { order: order("open", { closes_at: "2026-01-01T19:00:00Z" }), actor_user_id: "u_1" },
    at,
  );
  await deliver(reopened);
  const open = titled("Pizza order open").at(-1);
  expect(open).toMatchObject({ type: "moments.override.started", content: { state: "open" } });
  expect(await running()).toBe(1);
});

run(
  "ends On the way on an undo back to closed, and brings it back on an undone arrival",
  async () => {
    await deliver(placed());
    const undo = (state: string, from: string) =>
      event(
        "pizza.order.reverted",
        { order: order(state, { estimate_at: "2026-01-01T18:52:00Z" }), from_state: from, actor_user_id: "u_1" }, // prettier-ignore
        at,
      );
    await deliver(undo("closed", "placed"));
    expect(await running()).toBe(0);
    await deliver(placed());
    await deliver(arrived());
    await deliver(undo("placed", "arrived"));
    // Pizza is here ends and the order counts down to its estimate again.
    const live = await w.tx("demo", async (c) =>
      (await c.query(`SELECT dedupe_key FROM moments WHERE ended_at IS NULL`)).rows.map(
        (r) => r.dedupe_key,
      ),
    );
    expect(live).toEqual(["pizza:po_7"]);
  },
);

run("ends what an order shows when it is cancelled", async () => {
  await deliver(opened());
  await later(420);
  await deliver(closing());
  await deliver(cancelled());
  expect(await running()).toBe(0);
});

run(
  "starts no Food moment while Food is off, and still ends the one that runs (#918)",
  async () => {
    let food = true;
    const deps = {
      db: w.db,
      engine: w.engine,
      flush: () => w.outbox.flush(),
      now: () => w.now,
      foodOn: () => Promise.resolve(food),
    };
    const send = (e: Event) => w.tx("demo", () => handleTenantEvent(deps, e));
    await send(placed());
    expect(titled("On the way")).toHaveLength(1);
    food = false;
    await send(arrived());
    // The order's on the way ended with its arrival; Pizza is here never started.
    expect(titled("Pizza is here")).toHaveLength(0);
    expect(await running()).toBe(0);
    await send(opened());
    expect(titled("Pizza order open")).toHaveLength(0);
    expect(await running()).toBe(0);
  },
);

// "Pizza is here" goes full screen for the event's Screens setting `food_full_minutes` (#1184,
// decision 1 and 8; frame r5-01), then ends, and the food box shows the arrival.
const arrivedWith = (names: string[]) =>
  event("pizza.order.arrived", { order: order("arrived", { pickup: "the info desk" }), user_ids: ["u_1"], people: names.map((name, i) => ({ user_id: `u_${String(i)}`, name })) }, at); // prettier-ignore
const withHold = (minutes: number | undefined) => (e: Event) =>
  w.tx("demo", () =>
    handleTenantEvent(
      {
        db: w.db,
        engine: w.engine,
        flush: () => w.outbox.flush(),
        now: () => w.now,
        ...(minutes === undefined ? {} : { foodFullMinutes: () => Promise.resolve(minutes) }),
      },
      e,
    ),
  );

run(
  "a 30-minute last call keeps the rule's regions for Screen's arc, never the full screen alone",
  async () => {
    await deliver(event("pizza.order.closing", { order: order("open", { closes_at: "2026-01-01T18:48:00Z" }), closes_at: "2026-01-01T18:48:00Z" }, at)); // prettier-ignore
    const [last] = titled("Last call");
    expect(last).toMatchObject({
      regions: ["hero", "venue_rail", "ticker"],
      content: { stage: "last_call", closes_at: "2026-01-01T18:48:00Z" },
    });
  },
);

run(
  "Pizza is here holds the full screen for the set time, with the order's names (#1184)",
  async () => {
    await withHold(3)(arrivedWith(["Nova", "Kestrel", "Juno"]));
    const [here] = titled("Pizza is here");
    expect(here).toMatchObject({
      type: "moments.override.started",
      regions: ["full"],
      keep_ticker: true,
      expires_at: new Date(Date.parse(at) + 180_000).toISOString(),
      content: {
        names: [{ name: "Nova" }, { name: "Kestrel" }, { name: "Juno" }],
        names_more: null,
        pizza_count: 9,
        people_count: 6,
        holder_name: "Demo Player",
        pickup: "the info desk",
        fx: { kinds: "confetti-sparkles-party", from: new Date(at).toISOString() },
        drain: { at: new Date(Date.parse(at) + 180_000).toISOString(), end: new Date(Date.parse(at) + 360_000).toISOString() }, // prettier-ignore
      },
    });
    await later(150);
    expect(await running()).toBe(1);
    await later(60);
    // Its time is up: it ends, and the food box shows the order as arrived.
    expect(await running()).toBe(0);
  },
);

run("Pizza is here at 0 minutes goes straight to the food box (#1184)", async () => {
  await withHold(0)(arrivedWith(["Nova"]));
  expect(titled("Pizza is here")).toHaveLength(0);
});

run("Pizza is here holds 5 minutes by default, and names at most twelve (#1184)", async () => {
  const names = Array.from({ length: 14 }, (_, i) => `Player ${String(i + 1)}`);
  await withHold(undefined)(arrivedWith(names));
  const [here] = titled("Pizza is here");
  expect(here?.expires_at).toBe(new Date(Date.parse(at) + 300_000).toISOString());
  expect((here?.content as { names: unknown[] }).names).toHaveLength(12);
  expect(here?.content).toMatchObject({ names_more: "+2 more" });
});

// A "Pizza is here" that waits for the full screen (an emergency, a tournament window) opens with
// its drain bar full: the bar runs on the zone's on-air clock, not from the arrival (#1257).
run("Pizza is here's drain bar starts when it goes on air, not at the arrival", async () => {
  const urgent = await w.tx("demo", (c) =>
    w.engine.request(
      c,
      { class: "stream", kind: "takeover", regions: ["full"], zones: ["main"], template: "announcement", content: { title: "The final, live" }, origin: "crew", why: "test", ttl_seconds: null }, // prettier-ignore
      w.now,
    ),
  );
  await withHold(3)(arrivedWith(["Nova"]));
  await later(120);
  await w.tx("demo", async (c) => {
    const m = urgent.status === "started" ? urgent.moment : null;
    if (m !== null) await w.engine.end(c, m, "source_ended", null, w.now);
  });
  await later(30);
  const shown = titled("Pizza is here").filter((o) => o.type !== "moments.override.ended");
  const last = shown.at(-1) as { expires_at: string; content: { drain: { at: string; end: string } } }; // prettier-ignore
  expect(Date.parse(last.expires_at)).toBeGreaterThan(Date.parse(at) + 180_000);
  expect(last.content.drain.at).toBe(last.expires_at);
  expect(Date.parse(last.content.drain.end) - Date.parse(last.content.drain.at)).toBe(180_000);
});
