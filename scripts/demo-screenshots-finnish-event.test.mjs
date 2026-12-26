// The demo event made Finnish (#1604): the menus' toppings and what is on each pizza go Finnish
// and come back as they were; a pizza's own name stays.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fi, menuBody } from "./demo-screenshots-finnish-event.mjs";

// A pizzeria's menu as GET /api/pizza/pizzerias/{id} answers it (modules/pizza/src/menu-routes.ts).
const menu = {
  items: [
    { id: "m1", number: "1", name: "Margherita", description: "tomato, mozzarella", price_cents: 800, category: null }, // prettier-ignore
    { id: "m2", number: "20", name: "Vegetariana", description: "tomato, mushroom, pepper, olives", price_cents: 900, category: "Veggie" }, // prettier-ignore
  ],
  base: { id: "b", name: "Fantasia", description: "tomato, mozzarella", price_cents: 1000, included_toppings: 3, extra_topping_cents: 150 }, // prettier-ignore
  toppings: [
    { id: "t1", name: "Ham", description: null, price_cents: 100, tier: "normal" },
    { id: "t2", name: "Prosciutto", description: null, price_cents: 250, tier: "special" },
  ],
};

test("puts the menu back as PUT …/menu takes it", () => {
  assert.deepEqual(
    menuBody(menu, (t) => t),
    {
      items: [
        { number: "1", name: "Margherita", description: "tomato, mozzarella", price: 800 },
        { number: "20", name: "Vegetariana", description: "tomato, mushroom, pepper, olives", price: 900, category: "Veggie" }, // prettier-ignore
      ],
      base: { name: "Fantasia", description: "tomato, mozzarella", price: 1000, included_toppings: 3, extra_topping_price: 150 }, // prettier-ignore
      toppings: [
        { name: "Ham", description: null, price: 100, tier: "normal" },
        { name: "Prosciutto", description: null, price: 250, tier: "special" },
      ],
    },
  );
});

test("says the toppings in Finnish and keeps the pizzas' names", () => {
  const body = menuBody(menu, fi);
  assert.deepEqual(
    body.items.map((i) => [i.name, i.description]),
    [
      ["Margherita", "tomaatti, mozzarella"],
      ["Vegetariana", "tomaatti, herkkusieni, paprika, oliivit"],
    ],
  );
  assert.equal(body.base.description, "tomaatti, mozzarella");
  assert.deepEqual(body.toppings.map((t) => t.name), ["Kinkku", "Prosciutto"]);
});
