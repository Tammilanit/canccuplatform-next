/**
 * The pizza rule's sound (#1613, the product owner's answer of 2026-12-25 on #1082): "Pizza is
 * here" sounds when the order arrives, once per order; On the way is silent but keeps its picture.
 */
import { afterAll, beforeEach, expect, it } from "vitest";
import type pg from "pg";
import type { Event } from "@lanstage/kit";
import { handleTenantEvent } from "../src/consumer.js";
import { DATABASE_URL, freshDatabase, world } from "./helpers.js";
import type { World } from "./helpers.js";
import { event } from "./fixtures.js";

const run = DATABASE_URL ? it : it.skip;

const order = (state: string) => ({
  id: "po_7",
  seq: 7,
  state,
  pizzeria: { id: "pz_1", name: "Demo Pizzeria" },
  target_at: "2026-01-01T18:30:00Z",
  closes_at: "2026-01-01T18:30:00Z",
  estimate_at: "2026-01-01T18:52:00Z",
  holder: { user_id: "u_1", name: "Demo Player" },
  pizza_count: 9,
  people_count: 6,
  revision: 3,
});
const at = "2026-01-01T18:18:00Z";
const placed = () =>
  event("pizza.order.placed", { order: order("placed"), actor_user_id: "u_1" }, at);
const arrived = () =>
  event("pizza.order.arrived", { order: order("arrived"), user_ids: ["u_1"], people: [] }, at);
const backToPlaced = () =>
  event("pizza.order.reverted", { order: order("placed"), from_state: "arrived", actor_user_id: "u_1" }, at); // prettier-ignore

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

/** Screen's `food_full_minutes`: 5 by default, 0 for no full screen at all. */
const deliver = (e: Event, fullMinutes = 5) =>
  w.tx("demo", async () => {
    await handleTenantEvent(
      {
        db: w.db,
        engine: w.engine,
        flush: () => w.outbox.flush(),
        now: () => w.now,
        foodFullMinutes: () => Promise.resolve(fullMinutes),
      },
      e,
    );
  });
/** A minute on, past one sound at a time on the zone. */
const minuteOn = () => {
  w.now = new Date(w.now.getTime() + 60_000);
};
const played = () =>
  w
    .events("demo")
    .filter((e) => e.type === "moments.sound.played")
    .map((e) => (e.data.sound as { cue: string }).cue);
const started = (title: string) =>
  w
    .events("demo")
    .filter((e) => e.type === "moments.override.started")
    .map((e) => e.data.override as { content: { title?: string }; effect: unknown })
    .filter((o) => o.content.title === title);

run("On the way makes no sound, and keeps its picture", async () => {
  await deliver(placed());
  expect(played()).toEqual([]);
  const [way] = started("On the way");
  expect(way?.effect).toMatchObject({ name: expect.stringMatching(/pop|ripple/) as string });
});

run("Pizza is here sounds at the arrival, once per order, also when it arrives again", async () => {
  await deliver(placed());
  minuteOn();
  expect(played()).toEqual([]);
  await deliver(arrived());
  expect(played()).toEqual(["pizza.placed"]);
  minuteOn();
  await deliver(backToPlaced());
  minuteOn();
  await deliver(arrived());
  // A second Pizza is here started, silent.
  const arrivals = await w.tx(
    "demo",
    async (c) =>
    Number((await c.query(`SELECT count(*) AS n FROM moments WHERE dedupe_key = 'order-arrived:po_7'`)).rows[0]?.n), // prettier-ignore
  );
  expect(arrivals).toBe(2);
  expect(played()).toEqual(["pizza.placed"]);
});

run("an event's own cue for the rule sounds at the arrival", async () => {
  await w.tx("demo", (c) =>
    c.query(
      `INSERT INTO moments_rules (rule_id, settings, revision) VALUES ('pizza', '{"cue": "pizza.open"}', 1)`,
    ),
  );
  await deliver(placed());
  expect(played()).toEqual([]);
  minuteOn();
  await deliver(arrived());
  expect(played()).toEqual(["pizza.open"]);
});

run(
  "with no full screen (food_full_minutes 0) the arrival still sounds, once per order",
  async () => {
    await deliver(placed(), 0);
    minuteOn();
    await deliver(arrived(), 0);
    expect(started("Pizza is here")).toEqual([]);
    expect(played()).toEqual(["pizza.placed"]);
    minuteOn();
    await deliver(backToPlaced(), 0);
    minuteOn();
    await deliver(arrived(), 0);
    expect(played()).toEqual(["pizza.placed"]);
  },
);
