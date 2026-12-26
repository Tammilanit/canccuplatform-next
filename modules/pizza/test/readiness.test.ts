/**
 * Admin's readiness read (contracts/pizza.md, Readiness, for admin; #1602): a pizzeria to order
 * from, a menu for each, and somebody who takes the orders (Food's crew, as pizza has seen it).
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type pg from "pg";
import { ServiceIdentity } from "@lanstage/kit";
import { DATABASE_URL, SERVICE_KEY, TRUNCATE, freshDatabase, json, world } from "./helpers.js";
import type { World } from "./helpers.js";

let pool: pg.Pool;
let w: World;

beforeAll(async () => {
  if (DATABASE_URL) pool = await freshDatabase();
});
afterAll(async () => {
  if (DATABASE_URL) await pool.end();
});
beforeEach(async () => {
  if (!DATABASE_URL) return;
  await pool.query(TRUNCATE);
  w = await world(pool);
});

const read = (tenant: string, module = "admin") =>
  w.app.inject({
    method: "GET",
    url: `/internal/pizza/readiness?tenant_id=${tenant}`,
    headers: { host: "pizza:8080", ...new ServiceIdentity({ module, key: SERVICE_KEY }).headers("pizza") }, // prettier-ignore
  });

type Check = { id: string; ready: boolean; text: string; why: string; severity: string };
const checks = async (): Promise<Record<string, Check>> => {
  const res = await read("demo");
  expect(res.statusCode).toBe(200);
  return Object.fromEntries((json(res).checks as Check[]).map((c) => [c.id, c]));
};

async function pizzeria(name: string, items: { number: string; name: string }[]): Promise<string> {
  const id = json(await w.call("menus", "POST", "/api/pizza/pizzerias", { name })).id as string;
  if (items.length > 0)
    await w.call("menus", "PUT", `/api/pizza/pizzerias/${id}/menu`, { items, toppings: [] });
  return id;
}

describe.skipIf(!DATABASE_URL)("GET /internal/pizza/readiness", () => {
  it("an event without food set up has none of the three", async () => {
    const res = await read("demo");
    expect(json(res)).toEqual({
      checks: [
        {
          id: "pizza.pizzerias",
          name: "pizzeria",
          severity: "serious",
          ready: false,
          text: "No pizzeria to order from",
          why: "The Food page has nothing to order.",
          read_right: "pizza.menu.write",
          fix: { href: "/pizza/crew/pizzerias", label: "Add a pizzeria", right: "pizza.menu.write" }, // prettier-ignore
        },
        {
          id: "pizza.menu",
          name: "food menu",
          severity: "minor",
          ready: false,
          text: "No menu yet",
          why: "Add a pizzeria first, then its menu.",
          read_right: "pizza.menu.write",
          fix: { href: "/pizza/crew/pizzerias", label: "Add the menu", right: "pizza.menu.write" }, // prettier-ignore
        },
        {
          id: "pizza.crew",
          name: "food crew",
          severity: "minor",
          ready: false,
          text: "Nobody takes the food orders",
          why: "Stalled orders and \u201cHas it arrived?\u201d would reach nobody.",
          read_right: "pizza.order.manage",
          fix: { href: "/pizza/crew", label: "Open the food desk", right: "pizza.order.manage" },
        },
      ],
    });
  });

  it("a pizzeria without a menu is named; one with a menu is ready", async () => {
    await pizzeria("Demo Pizzeria", [{ number: "1", name: "Margherita" }]);
    const grill = await pizzeria("Demo Grill", []);
    let found = await checks();
    expect(found["pizza.pizzerias"]?.ready).toBe(true);
    expect(found["pizza.menu"]).toMatchObject({
      ready: false,
      text: "Demo Grill has no menu",
      why: "Nobody can order from it.",
    });
    await w.call("menus", "PUT", `/api/pizza/pizzerias/${grill}/menu`, {
      items: [{ number: "7", name: "Burger" }],
      toppings: [],
    });
    found = await checks();
    expect(found["pizza.menu"]?.ready).toBe(true);
  });

  it("a pizzeria offering only an own pizza has a menu; a base without toppings is none", async () => {
    const own = await pizzeria("Demo Own", []);
    const menu = (toppings: { name: string; price: number }[]) =>
      w.call("menus", "PUT", `/api/pizza/pizzerias/${own}/menu`, {
        items: [],
        base: { name: "Own pizza", price: 700 },
        toppings,
      });
    await menu([]);
    expect((await checks())["pizza.menu"]).toMatchObject({ ready: false, text: "Demo Own has no menu" }); // prettier-ignore
    await menu([{ name: "Olives", price: 100 }]);
    expect((await checks())["pizza.menu"]?.ready).toBe(true);
  });

  it("counts two pizzerias without a menu, and leaves hidden ones out", async () => {
    await pizzeria("Demo Grill", []);
    await pizzeria("Demo Kebab", []);
    const hidden = await pizzeria("Demo Old", []);
    await w.call("menus", "PATCH", `/api/pizza/pizzerias/${hidden}`, { hidden: true });
    expect((await checks())["pizza.menu"]).toMatchObject({
      ready: false,
      text: "Two pizzerias have no menu",
      why: "Demo Grill and Demo Kebab.",
    });
  });

  it("somebody takes the orders once Food has seen its crew", async () => {
    // Opening a Food page with pizza.order.manage makes that person Food's crew (pizza_crew).
    await w.call("crew", "GET", "/api/pizza/orders");
    expect((await checks())["pizza.crew"]?.ready).toBe(true);
  });

  it("answers admin alone, and only for an event it knows", async () => {
    expect((await read("demo", "screen")).statusCode).toBe(403);
    expect((await read("nowhere")).statusCode).toBe(404);
  });
});
