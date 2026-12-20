/**
 * The food box's suites (food.test.ts, food-words.test.ts): one harness with the event's default
 * zones, pizza's orders as its events carry them, and the box as `GET /api/screen/now` serves it.
 */
import { afterAll, beforeAll, beforeEach, expect } from "vitest";
import { newId, withTenant } from "@lanstage/kit";
import type { Event } from "@lanstage/kit";
import { applyFoodEvent } from "../src/compose/food.js";
import { call, harness } from "./helpers.js";
import type { Harness } from "./helpers.js";

export const NOW = "2026-01-01T17:00:00Z";
const person = (name: string) => ({ user_id: `u_${name}`, discord_user_id: null, name });

/** Pizza's catalog Order `po_<seq>`: open at Demo Pizzeria, 9 pizzas, closing 17:30. */
export function order(id: string, over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id,
    seq: Number(id.slice(3)),
    state: "open",
    pizzeria: { id: "pz_1", name: "Demo Pizzeria" },
    target_at: "2026-01-01T17:30:00Z",
    closes_at: "2026-01-01T17:30:00Z",
    estimate_at: null,
    pickup: null,
    holder: person("Demo Player"),
    pizza_count: 9,
    people_count: 7,
    opened_at: "2026-01-01T16:40:00Z",
    closed_at: null,
    placed_at: null,
    arrived_at: null,
    done_at: null,
    revision: 1,
    ...over,
  };
}

interface Widget {
  widget: string;
  view: Record<string, unknown>;
}

export interface FoodSuite {
  /** Set by the suite's first `beforeAll`. */
  h: Harness;
  apply: (type: string, data: Record<string, unknown>) => Promise<void>;
  box: () => Promise<Record<string, unknown>>;
}

/**
 * Registers the suite's hooks, so call it first in its `describe`: each test starts at NOW with no
 * orders and the event's settings unset.
 */
export function foodSuite(): FoodSuite {
  const s = {} as FoodSuite;
  beforeAll(async () => {
    s.h = await harness();
    s.h.sources.event = { name: "Demo Event" };
    s.h.sources.agenda = { current: [], next: [] };
    // The event's default zones are made at its first read.
    await call(s.h, "GET", "/api/screen/zones", { session: "admin" });
  });
  afterAll(async () => {
    await s.h.close();
  });
  beforeEach(async () => {
    s.h.clock.now = Date.parse(NOW);
    s.h.settings.alpha = {};
    await withTenant("alpha", () =>
      s.h.db.tenant((c) => c.query("DELETE FROM screen_food_orders")),
    );
  });
  const pizza = (type: string, data: Record<string, unknown>): Event => ({
    id: newId(),
    type,
    version: 1,
    time: new Date(s.h.clock.now).toISOString(),
    source: "pizza",
    tenant: "alpha",
    data: { actor_user_id: null, ...data },
  });
  s.apply = (type, data) => withTenant("alpha", () => applyFoodEvent(s.h.db, pizza(type, data)));
  s.box = async () => {
    const res = await call(s.h, "GET", "/api/screen/now?zone=main", { host: "alpha.test" });
    expect(res.statusCode).toBe(200);
    const regions = res.json<{ regions: { widgets: Widget[] }[] }>().regions;
    const found = regions.flatMap((r) => r.widgets).find((w) => w.widget === "food_status");
    expect(found).toBeDefined();
    return found?.view ?? {};
  };
  return s;
}
