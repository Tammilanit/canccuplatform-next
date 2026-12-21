/**
 * Food's status for admin's control center (contracts/pizza.md, Status; #744): how many orders are
 * open, and when the next of them closes, for the Food tile; and the orders closed but not called in
 * yet, for its "Needs you" rows.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type pg from "pg";
import { ServiceIdentity } from "@lanstage/kit";
import {
  DATABASE_URL,
  SERVICE_KEY,
  closesAt,
  freshDatabase,
  json,
  open,
  seedPizzerias,
  world,
} from "./helpers.js";
import type { World } from "./helpers.js";

let pool: pg.Pool;
let w: World;
let pz: string;
let grill: string;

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
});

const status = (tenant: string, module: string | null = "admin") =>
  w.app.inject({
    method: "GET",
    url: `/internal/pizza/status?tenant_id=${tenant}`,
    headers: {
      host: "pizza:8080",
      ...(module === null
        ? {}
        : new ServiceIdentity({ module, key: SERVICE_KEY }).headers("pizza")),
    },
  });

describe.skipIf(!DATABASE_URL)("Food's status for admin", () => {
  it("counts the open orders and names the next close", async () => {
    expect((await status("demo")).json()).toEqual({
      open_orders: 0,
      next_close_at: null,
      not_called_in: [],
    });
    const late = json(await open(w, "pena", pz, { closes_at: closesAt(w, 90) }));
    json(await open(w, "anni", grill, { closes_at: closesAt(w, 30) }));
    expect((await status("demo")).json()).toMatchObject({
      open_orders: 2,
      next_close_at: closesAt(w, 30),
      not_called_in: [],
    });
    // A closed order no longer takes orders, so it is not open; until someone calls it in, it
    // needs the crew.
    await w.call("pena", "POST", `/api/pizza/orders/${String(late.id)}/close`, {});
    const said = (await status("demo")).json<Record<string, unknown>>();
    expect(said).toMatchObject({ open_orders: 1, next_close_at: closesAt(w, 30) });
    const [waiting, ...more] = said.not_called_in as Record<string, unknown>[];
    expect(more).toEqual([]);
    expect(Object.keys(waiting ?? {}).sort()).toEqual([
      "closed_at",
      "holder_name",
      "id",
      "pizzeria_name",
      "seq",
    ]);
    expect(waiting?.id).toBe(late.id);
    expect(typeof waiting?.seq).toBe("number");
    expect(typeof waiting?.pizzeria_name).toBe("string");
    expect(typeof waiting?.closed_at).toBe("string");
  });

  it("answers only admin's service identity, and 404 for an event it does not know", async () => {
    const refused = await status("demo", "moments");
    expect(refused.statusCode).toBe(403);
    expect(refused.json<{ error: { code: string } }>().error.code).toBe("service_forbidden");
    expect((await status("demo", null)).statusCode).toBe(401);
    expect((await status("nowhere")).statusCode).toBe(404);
  });
});
