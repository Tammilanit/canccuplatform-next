// @vitest-environment happy-dom
/**
 * The food box after "Pizza is here" has played full screen (#1184, frame r5-02): the quiet
 * "arrived" state, "Collect at …", the counts, "arrived HH:MM · N min ago", the order's QR and the
 * warm frame. The minutes are the device's (widget.ts, liveView), so no rebuild each minute.
 */
import { describe, expect, it } from "vitest";
import { foodView } from "../src/compose/food-view.js";
import type { FoodOrder } from "../src/compose/food.js";
import type { ZoneFacts } from "../src/compose/widgets.js";
import { drawWidget, liveView } from "../player/src/widget.js";

const NOW = Date.parse("2026-12-11T21:36:00Z");
const facts = { now: new Date(NOW), timeZone: "Europe/Helsinki", origin: "https://demo.example" } as ZoneFacts; // prettier-ignore
const order = (over: Partial<FoodOrder> = {}): FoodOrder => ({
  id: "po_2",
  seq: 2,
  state: "arrived",
  pizzeria_name: "Demo Pizzeria",
  target_at: null,
  closes_at: null,
  estimate_at: null,
  pickup: "the info desk",
  holder_name: "Juno",
  pizza_count: 14,
  people_count: 11,
  placed_at: null,
  arrived_at: "2026-12-11T21:30:00Z",
  ...over,
});

describe("the food box's arrived state (r5-02)", () => {
  it("says where to collect, the counts, when it arrived and the order's QR", () => {
    const v = foodView([order()], facts, true);
    expect(v?.arrived).toMatchObject({
      order_text: "Order 2",
      place: "the info desk",
      holder: null,
      counts_text: "14 pizzas · 11 people",
      arrived_text: "arrived 23:30",
      at: "2026-12-11T21:30:00Z",
      qr: { url: "https://demo.example/pizza/orders/po_2" },
    });
  });

  it("names the holder when no place was noted, and none for an order still open", () => {
    expect(foodView([order({ pickup: null })], facts, true)?.arrived).toMatchObject({ place: null, holder: "Juno" }); // prettier-ignore
    expect(foodView([order({ state: "open", closes_at: "2026-12-11T22:00:00Z" })], facts, true)?.arrived).toBeNull(); // prettier-ignore
  });

  it("leaves the card out while another order is shown, so the box keeps every order's row", () => {
    const next = order({ id: "po_3", seq: 3, state: "placed", arrived_at: null, estimate_at: "2026-12-11T22:10:00Z" }); // prettier-ignore
    const v = foodView([order(), next], facts, true);
    expect(v?.orders).toHaveLength(2);
    expect(v?.arrived).toBeNull();
  });

  it("shows the order the box shows, never another day's of the same number (#1257)", () => {
    // Yesterday's order 2 at the same pizzeria, never marked done: arrived, but no longer shown.
    const old = order({ id: "po_1", pizza_count: 3, arrived_at: "2026-12-10T19:00:00Z" });
    const v = foodView([old, order()], facts, true);
    expect(v?.arrived).toMatchObject({ counts_text: "14 pizzas · 11 people", qr: { url: "https://demo.example/pizza/orders/po_2" } }); // prettier-ignore
  });

  it("counts the minutes since it arrived on the device and draws the quiet card", () => {
    const v = foodView([order()], facts, true) ?? {};
    const live = liveView("food_status", v, NOW, "Europe/Helsinki");
    expect((live.arrived as Record<string, unknown>).ago_text).toBe("6 min ago");
    const el = drawWidget("food_status", null, { qr: null, stale: false, empty: false, ...live }, []); // prettier-ignore
    const text = (s: string) => el.querySelector(s)?.textContent;
    expect(text(".lanstage-widget__arrived-title")).toBe("Pizza is here");
    expect(text(".lanstage-widget__arrived-collect")).toBe("Collect at the info desk");
    expect(text(".lanstage-widget__arrived-when")).toBe("arrived 23:30 · 6 min ago");
    expect(el.querySelector(".lanstage-widget__arrived-qr img")).not.toBeNull();
  });
});
