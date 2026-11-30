/**
 * Concurrency (E1, E2, E12), sized for a party of about 70 (O1): every transition is one
 * conditional update, so of two racing requests one wins, and every change sends one event.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type pg from "pg";
import {
  DATABASE_URL,
  errorOf,
  freshDatabase,
  itemId,
  json,
  open,
  seedPizzerias,
  types,
  world,
} from "./helpers.js";
import type { World } from "./helpers.js";
import { people, sent, statuses, waitForLockWaiter } from "./races-support.js";

let pool: pg.Pool;
let w: World;
let pz: string;
let grill: string;
let margherita: string;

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
  ({ pz, grill } = await seedPizzerias(w));
  margherita = await itemId(w, pz, "1");
});

describe.skipIf(!DATABASE_URL)("races", () => {
  it("takes 70 people joining at once, each pizza counted once, revisions in order", async () => {
    const id = json(await open(w, "pena", pz)).id as string;
    const rs = await Promise.all(
      people(70).map((p) =>
        w.call(p, "POST", `/api/pizza/orders/${id}/items`, {
          kind: "menu",
          menu_item_id: margherita,
        }),
      ),
    );
    expect(rs.every((r) => r.statusCode === 201)).toBe(true);
    const d = json(await w.call("pena", "GET", `/api/pizza/orders/${id}`));
    expect(d).toMatchObject({ pizza_count: 70, people_count: 70, revision: 71 });
    const added = (await sent(w)).filter((e) => e.type === "pizza.item.added");
    expect(added).toHaveLength(70);
    expect(added.map((e) => e.data.order_revision).sort((a, b) => Number(a) - Number(b))).toEqual(
      Array.from({ length: 70 }, (_, i) => i + 2),
    );
    expect(new Set(added.map((e) => e.data.pizza_count)).size).toBe(70);
  });

  it("holds the per-person cap when one person adds ten at once", async () => {
    const id = json(await open(w, "pena", pz)).id as string;
    const rs = await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        w.call("anni", "POST", `/api/pizza/orders/${id}/items`, { kind: "text", text: `t${i}` }),
      ),
    );
    expect(statuses(rs)).toEqual([201, 201, 201, 201, 201, 409, 409, 409, 409, 409]);
  });

  /**
   * A pizza's write that waited on the order's row while another took the pizza out: the order's
   * row is held, the write starts, the pizza goes and the row is let go.
   */
  async function whileRemoved(
    pizza: string,
    write: () => ReturnType<World["call"]>,
  ): Promise<Awaited<ReturnType<World["call"]>>> {
    const other = await pool.connect();
    try {
      await other.query("BEGIN");
      await other.query(
        "SELECT 1 FROM pizza_orders WHERE id = (SELECT order_id FROM pizza_items WHERE id = $1) FOR UPDATE",
        [pizza],
      );
      const waiting = write();
      await waitForLockWaiter(pool, other);
      await other.query("DELETE FROM pizza_items WHERE id = $1", [pizza]);
      await other.query("COMMIT");
      return await waiting;
    } finally {
      other.release();
    }
  }

  it("answers 404 to a pizza's removal that waited behind another removal, without a second event", async () => {
    const id = json(await open(w, "pena", pz)).id as string;
    const pizza = json(
      await w.call("anni", "POST", `/api/pizza/orders/${id}/items`, {
        kind: "menu",
        menu_item_id: margherita,
      }),
    ).id as string;
    const r = await whileRemoved(pizza, () =>
      w.call("pena", "DELETE", `/api/pizza/items/${pizza}`),
    );
    expect(r.statusCode).toBe(404);
    expect(types(w.events())).not.toContain("pizza.item.removed");
    expect(w.audit.map((a) => a.action)).not.toContain("pizza.item.removed");
  });

  it("answers 404, not 500, to a pizza's edit that waited behind its removal", async () => {
    const id = json(await open(w, "pena", pz)).id as string;
    const pizza = json(
      await w.call("anni", "POST", `/api/pizza/orders/${id}/items`, {
        kind: "menu",
        menu_item_id: margherita,
      }),
    ).id as string;
    const r = await whileRemoved(pizza, () =>
      w.call("anni", "PUT", `/api/pizza/items/${pizza}`, { kind: "text", text: "kebab" }),
    );
    expect(r.statusCode).toBe(404);
    expect(types(w.events())).not.toContain("pizza.item.changed");
  });

  it("answers 404 to a price write that waited behind the pizza's removal, the order untouched", async () => {
    const id = json(await open(w, "pena", pz)).id as string;
    const pizza = json(
      await w.call("anni", "POST", `/api/pizza/orders/${id}/items`, {
        kind: "menu",
        menu_item_id: margherita,
      }),
    ).id as string;
    const revision = json(await w.call("pena", "GET", `/api/pizza/orders/${id}`)).revision;
    const r = await whileRemoved(pizza, () =>
      w.call("pena", "PUT", `/api/pizza/items/${pizza}/price`, { price_cents: 1200 }),
    );
    expect(r.statusCode).toBe(404);
    expect(errorOf(r).code).toBe("not_found");
    expect(json(await w.call("pena", "GET", `/api/pizza/orders/${id}`)).revision).toBe(revision);
  });

  it("tells the owner once when they and the holder remove the same pizza at once", async () => {
    const id = json(await open(w, "pena", pz)).id as string;
    const pizza = json(
      await w.call("anni", "POST", `/api/pizza/orders/${id}/items`, {
        kind: "menu",
        menu_item_id: margherita,
      }),
    ).id as string;
    const rs = await Promise.all([
      w.call("anni", "DELETE", `/api/pizza/items/${pizza}`),
      w.call("pena", "DELETE", `/api/pizza/items/${pizza}`),
    ]);
    expect(statuses(rs)).toEqual([204, 404]);
    expect(types(await sent(w)).filter((t) => t === "pizza.item.removed")).toHaveLength(1);
  });

  it("opens one order per pizzeria when ten open at once", async () => {
    const rs = await Promise.all(people(10).map((p) => open(w, p, pz)));
    expect(rs.filter((r) => r.statusCode === 201)).toHaveLength(1);
    expect(
      rs.filter((r) => r.statusCode === 409).every((r) => errorOf(r).code === "another_open"),
    ).toBe(true);
  });

  it("keeps to the event's limit of open orders when pizzerias open at once (O5)", async () => {
    const s = await w.deps.settings("demo");
    w.settings.set("demo", { ...s, max_open_orders: 1 });
    const rs = await Promise.all([open(w, "pena", pz), open(w, "anni", grill)]);
    expect(statuses(rs)).toEqual([201, 409]);
  });

  it("gives one seq per order, even when they open at once", async () => {
    const third = json(await w.call("menus", "POST", "/api/pizza/pizzerias", { name: "Third" }))
      .id as string;
    const rs = await Promise.all([
      open(w, "pena", pz),
      open(w, "anni", grill),
      open(w, "mikko", third),
    ]);
    expect(rs.map((r) => json(r).seq).sort()).toEqual([1, 2, 3]);
  });

  it.each([
    ["close", [], "pizza.order.closed"],
    ["place", ["close"], "pizza.order.placed"],
    ["arrive", ["place"], "pizza.order.arrived"],
    ["done", ["place", "arrive"], "pizza.order.done"],
    ["undo", ["place"], "pizza.order.reverted"],
    ["cancel", [], "pizza.order.cancelled"],
    ["release", [], "pizza.order.released"],
    ["reopen", ["close"], "pizza.order.reopened"],
  ])("runs %s once when the holder and the crew press it at once", async (step, before, type) => {
    const id = json(await open(w, "pena", pz)).id as string;
    await w.call("anni", "POST", `/api/pizza/orders/${id}/items`, {
      kind: "menu",
      menu_item_id: margherita,
    });
    for (const b of before) await w.call("pena", "POST", `/api/pizza/orders/${id}/${b}`, {});
    const already = (await sent(w)).length;
    const rs = await Promise.all(
      ["pena", "crew", "pena", "crew"].map((who) =>
        w.call(who, "POST", `/api/pizza/orders/${id}/${step}`, {}),
      ),
    );
    expect(rs.filter((r) => r.statusCode === 200).length).toBeGreaterThanOrEqual(1);
    // The loser is told why: 409 for a step already taken, 403 once the release left it unheld.
    expect(rs.every((r) => [200, 403, 409].includes(r.statusCode))).toBe(true);
    expect(types((await sent(w)).slice(already)).filter((t) => t === type)).toHaveLength(1);
  });

  it("never leaves a pizza from another pizzeria's menu when the pizzeria changes during an add (E6)", async () => {
    for (let round = 0; round < 8; round++) {
      await pool.query(
        "TRUNCATE pizza_receipts, pizza_paid, pizza_due, pizza_items, pizza_order_log, pizza_orders",
      );
      const id = json(await open(w, "pena", pz)).id as string;
      await Promise.all([
        w.call("pena", "PATCH", `/api/pizza/orders/${id}`, { pizzeria_id: grill }),
        w.call("anni", "POST", `/api/pizza/orders/${id}/items`, {
          kind: "menu",
          menu_item_id: margherita,
        }),
      ]);
      const { rows } = await pool.query(
        `SELECT count(*)::int AS n FROM pizza_items i
           JOIN pizza_orders o ON o.id = i.order_id
           JOIN pizza_menu_entries m ON m.id = i.menu_item_id
          WHERE m.pizzeria_id <> o.pizzeria_id`,
      );
      expect((rows[0] as { n: number }).n).toBe(0);
    }
  });

  it("never lets a pizza in after the close wins the race", async () => {
    const id = json(await open(w, "pena", pz)).id as string;
    const rs = await Promise.all([
      ...people(15).map((p) =>
        w.call(p, "POST", `/api/pizza/orders/${id}/items`, { kind: "text", text: "x" }),
      ),
      w.call("pena", "POST", `/api/pizza/orders/${id}/close`, {}),
    ]);
    const added = rs.slice(0, 15).filter((r) => r.statusCode === 201).length;
    const d = json(await w.call("pena", "GET", `/api/pizza/orders/${id}`));
    expect(d.state).toBe("closed");
    expect(d.pizza_count).toBe(added);
  });
  /** An order brought to "arrived" with Anni's pizza, then made done by the timer while `write` waits on its row. */
  async function whileDone(
    write: (id: string, pizza: string) => ReturnType<World["call"]>,
  ): Promise<{ id: string; res: Awaited<ReturnType<World["call"]>>; revision: number }> {
    const id = json(await open(w, "pena", pz)).id as string;
    const pizza = json(
      await w.call("anni", "POST", `/api/pizza/orders/${id}/items`, {
        kind: "menu",
        menu_item_id: margherita,
      }),
    ).id as string;
    await w.call("pena", "POST", `/api/pizza/orders/${id}/place`, {});
    await w.call("pena", "POST", `/api/pizza/orders/${id}/arrive`, { pickup: "Info desk" });
    const other = await pool.connect();
    try {
      await other.query("BEGIN");
      await other.query("SELECT 1 FROM pizza_orders WHERE id = $1 FOR UPDATE", [id]);
      const waiting = write(id, pizza);
      await waitForLockWaiter(pool, other);
      const { rows } = await other.query(
        `UPDATE pizza_orders SET state = 'done', done_at = now(), done_reason = 'timer', revision = revision + 1
         WHERE id = $1 RETURNING revision`,
        [id],
      );
      await other.query("COMMIT");
      return { id, res: await waiting, revision: (rows[0] as { revision: number }).revision };
    } finally {
      other.release();
    }
  }

  it("answers a pizza's hand-out tick that waited while the order turned done with the order as it is", async () => {
    const { id, res, revision } = await whileDone((_id, pizza) =>
      w.call("anni", "POST", `/api/pizza/items/${pizza}/hand-out`, { handed_out: true }),
    );
    expect(res.statusCode).toBe(200);
    expect(json(res)).toMatchObject({ state: "done", revision });
    expect(json(await w.call("pena", "GET", `/api/pizza/orders/${id}`)).revision).toBe(revision);
  });

  it('answers "Everyone got theirs" that waited while the order turned done with the order as it is', async () => {
    const { res, revision } = await whileDone((id) =>
      w.call("pena", "POST", `/api/pizza/orders/${id}/hand-out`, {}),
    );
    expect(res.statusCode).toBe(200);
    expect(json(res)).toMatchObject({ state: "done", revision });
  });
});
