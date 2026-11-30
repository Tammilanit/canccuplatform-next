/**
 * Holding an order under concurrency (E1, E12): of racing claims one wins, a take-over takes a held
 * order, and every change of holder sends one event.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type pg from "pg";
import {
  DATABASE_URL,
  errorOf,
  freshDatabase,
  json,
  open,
  seedPizzerias,
  types,
  world,
} from "./helpers.js";
import type { World } from "./helpers.js";
import { must } from "./fixtures.js";
import { people, sent, statuses, waitForLockWaiter } from "./races-support.js";

let pool: pg.Pool;
let w: World;
let pz: string;

beforeAll(async () => {
  if (DATABASE_URL) pool = await freshDatabase();
});
afterAll(async () => {
  if (DATABASE_URL) await pool.end();
});
beforeEach(async () => {
  if (!DATABASE_URL) return;
  await pool.query(
    "TRUNCATE pizza_receipts, pizza_paid, pizza_pay_details, pizza_reader_keys, pizza_reads, pizza_due, pizza_crew, pizza_pizzerias, pizza_menu_entries, pizza_orders, pizza_items, pizza_order_log, pizza_idempotency, pizza_outbox, pizza_outbox_tenants, pizza_tenants",
  );
  w = await world(pool);
  ({ pz } = await seedPizzerias(w));
});

describe.skipIf(!DATABASE_URL)("hold races", () => {
  it("lets one of twenty claims win; the rest get 409 claimed with the holder (E1)", async () => {
    const id = json(await open(w, "pena", pz)).id as string;
    await w.call("pena", "POST", `/api/pizza/orders/${id}/release`, {});
    const rs = await Promise.all(
      people(20).map((p) => w.call(p, "POST", `/api/pizza/orders/${id}/claim`, {})),
    );
    expect(rs.filter((r) => r.statusCode === 200)).toHaveLength(1);
    const winner = json(must(rs.find((r) => r.statusCode === 200))).holder as { name: string };
    for (const r of rs.filter((x) => x.statusCode !== 200)) {
      expect(r.statusCode).toBe(409);
      expect(errorOf(r)).toMatchObject({ code: "claimed", holder: winner.name });
    }
    expect(types(await sent(w)).filter((t) => t === "pizza.order.claimed")).toHaveLength(1);
  });

  it("lets one of two crews' take-overs win, one event each", async () => {
    const id = json(await open(w, "pena", pz)).id as string;
    const rs = await Promise.all(
      ["crew", "admin"].map((c) => w.call(c, "POST", `/api/pizza/orders/${id}/take-over`, {})),
    );
    // Both may win in turn (a take-over takes a held order), but never lose an event.
    const ok = rs.filter((r) => r.statusCode === 200).length;
    expect(types(await sent(w)).filter((t) => t === "pizza.order.claimed")).toHaveLength(ok);
  });

  it("keeps both take-overs' events when another request is sending the outbox (#907)", async () => {
    const id = json(await open(w, "pena", pz)).id as string;
    // CI's interleaving, made certain: another request's flush holds the sender lock (its last,
    // empty pass) while both take-overs commit, so their own flushes find it taken and return.
    const sender = await pool.connect();
    let rs: { statusCode: number }[];
    try {
      await sender.query("BEGIN");
      await sender.query("SELECT pg_advisory_xact_lock(hashtextextended('pizza_outbox:demo', 0))");
      rs = await Promise.all(
        ["crew", "admin"].map((c) => w.call(c, "POST", `/api/pizza/orders/${id}/take-over`, {})),
      );
      await sender.query("COMMIT");
    } finally {
      sender.release();
    }
    expect(statuses(rs)).toEqual([200, 200]);
    expect(types(await sent(w)).filter((t) => t === "pizza.order.claimed")).toHaveLength(2);
  });

  it("refuses the holder's release once the crew's take-over has committed", async () => {
    const id = json(await open(w, "pena", pz)).id as string;
    // The take-over commits while the release is under way: a transaction holds the order's row,
    // the release starts, and the order passes to the crew before the row is let go.
    const takeOver = await pool.connect();
    try {
      await takeOver.query("BEGIN");
      await takeOver.query("SELECT 1 FROM pizza_orders WHERE id = $1 FOR UPDATE", [id]);
      const releasing = w.call("pena", "POST", `/api/pizza/orders/${id}/release`, {});
      await waitForLockWaiter(pool, takeOver);
      await takeOver.query(
        `UPDATE pizza_orders SET holder_user_id = 'u_crew', holder_name = 'Crew', revision = revision + 1
          WHERE id = $1`,
        [id],
      );
      await takeOver.query("COMMIT");
      const r = await releasing;
      expect(r.statusCode).toBe(403);
    } finally {
      takeOver.release();
    }
    const d = json(await w.call("crew", "GET", `/api/pizza/orders/${id}`));
    expect(d.holder).toMatchObject({ user_id: "u_crew" });
    expect(types(w.events())).not.toContain("pizza.order.released");
  });
});
