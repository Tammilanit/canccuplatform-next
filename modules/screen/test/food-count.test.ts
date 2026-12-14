/**
 * The food box's pizza count reads as English does (#1142): "1 pizza", "2 pizzas", "0 pizzas".
 * On `foodFields` itself, so it runs without a database (food-words.test.ts has the events).
 */
import { describe, expect, it } from "vitest";
import { foodFields } from "../src/compose/food.js";
import type { FoodOrder } from "../src/compose/food.js";

const NOW = Date.parse("2026-01-01T16:00:00Z");
const open = (pizzas: number): FoodOrder => ({
  id: "po_1",
  seq: 1,
  state: "open",
  pizzeria_name: "Demo Pizzeria",
  target_at: "2026-01-01T17:30:00Z",
  closes_at: "2026-01-01T17:30:00Z",
  estimate_at: null,
  pickup: null,
  holder_name: "Demo Player",
  pizza_count: pizzas,
  people_count: 1,
  placed_at: null,
  arrived_at: null,
});
const words = (pizzas: number) => {
  const time = (iso: string | null) => (iso === null ? null : iso.slice(11, 16));
  const fields = foodFields([open(pizzas)], { nowMs: NOW, time, names: true });
  const [row] = fields?.orders as { status_text: string; detail_text: string | null }[];
  return [row?.status_text, row?.detail_text];
};

describe("the food box's pizza count", () => {
  it('says "1 pizza" for one and "pizzas" for any other count', () => {
    expect(words(1)).toEqual(["Open · closes 17:30 · 1 pizza", "1 pizza"]);
    expect(words(2)).toEqual(["Open · closes 17:30 · 2 pizzas", "2 pizzas"]);
    expect(words(0)).toEqual(["Open · closes 17:30 · 0 pizzas", "0 pizzas"]);
  });
});
