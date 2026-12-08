/**
 * The food box's words (#771, #918, #982; contracts/screen.md, Widgets): who to collect an order
 * from, the first order's time large with what it is, the hero's countdown with its words, and
 * each fact once: a row says only what the lead leaves out.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { DATABASE_URL } from "./helpers.js";
import type { Harness } from "./helpers.js";
import { foodSuite, order } from "./food-suite.js";

describe.skipIf(!DATABASE_URL)("the food box's words", () => {
  const s = foodSuite();
  const { apply, box } = s;
  let h: Harness;
  beforeAll(() => {
    h = s.h;
  });

  it("puts an order that is here first, with whom to collect it from", async () => {
    await apply("pizza.order.opened", { order: order("po_2") });
    await apply("pizza.order.arrived", {
      order: order("po_1", { state: "arrived", arrived_at: "2026-01-01T16:55:00Z", revision: 6 }),
      user_ids: ["u_a"],
      people: [],
    });
    const v = await box();
    expect(v).toMatchObject({ seq: 1, state: "arrived" });
    expect((v.orders as { status_text: string }[])[0]?.status_text).toBe(
      "Pizza is here · collect from Demo Player",
    );
  });

  // #771: the attendee's page and the notice say the pickup place; the box said the holder's name.
  it("says where to collect it when the holder named a place, whatever the names setting", async () => {
    await apply("pizza.order.arrived", {
      order: order("po_1", {
        state: "arrived",
        arrived_at: "2026-01-01T16:55:00Z",
        pickup: "Entrance table",
        revision: 6,
      }),
      user_ids: [],
      people: [],
    });
    const rows = async () => (await box()).orders as { status_text: string }[];
    expect((await rows())[0]?.status_text).toBe("Pizza is here · collect at Entrance table");
    h.settings.alpha = { food_holder_names: false };
    expect((await rows())[0]?.status_text).toBe("Pizza is here · collect at Entrance table");
  });

  // #771, the screen-energy rule: the first order's time, large, with its words small beside it.
  // #982: each big time says what it is, the countdown's too.
  it("leads with the first order's close or estimate time, nothing to lead with otherwise", async () => {
    await apply("pizza.order.opened", { order: order("po_1") });
    expect(await box()).toMatchObject({
      big_label: "Order closes at",
      big_text: "17:30",
      countdown_label: "Closes in",
    });
    await apply("pizza.order.placed", {
      order: order("po_1", {
        state: "placed",
        placed_at: "2026-01-01T16:31:00Z",
        estimate_at: "2026-01-01T17:31:00Z",
        revision: 4,
      }),
    });
    expect(await box()).toMatchObject({
      big_label: "Arrives about",
      big_text: "17:31",
      countdown_label: "Arrives in",
    });
    await apply("pizza.order.arrived", {
      order: order("po_1", { state: "arrived", arrived_at: "2026-01-01T16:55:00Z", revision: 6 }),
      user_ids: [],
      people: [],
    });
    expect(await box()).toMatchObject({ big_label: null, big_text: null, countdown_label: null });
  });

  // #982: the hero said "Open · closes 13:58" over the time and again under the pizzeria.
  it("says each fact once: the lead's row keeps only what the lead leaves out", async () => {
    await apply("pizza.order.opened", { order: order("po_2") });
    await apply("pizza.order.placed", {
      order: order("po_1", {
        state: "placed",
        pizzeria: { id: "pz_2", name: "Demo Trattoria" },
        placed_at: "2026-01-01T16:31:00Z",
        estimate_at: "2026-01-01T17:31:00Z",
        revision: 4,
      }),
    });
    const rows = async () =>
      (await box()).orders as { status_text: string; detail_text: string | null }[];
    expect(await rows()).toEqual([
      expect.objectContaining({ detail_text: "9 pizzas" }),
      expect.objectContaining({ detail_text: "On the way · about 17:31" }),
    ]);
    await apply("pizza.order.cancelled", {
      order: order("po_2", { state: "cancelled", revision: 9 }),
      reason: "cancelled",
    });
    expect(await rows()).toEqual([expect.objectContaining({ detail_text: null })]);
    // Late, it has no lead: its row says it all.
    h.clock.now = Date.parse("2026-01-01T17:32:00Z");
    expect(await rows()).toEqual([
      expect.objectContaining({ detail_text: "On the way · running late" }),
    ]);
  });

  it('says an order on the way is late once its estimate has passed, never "about" it (#918)', async () => {
    await apply("pizza.order.placed", {
      order: order("po_1", {
        state: "placed",
        placed_at: "2026-01-01T16:31:00Z",
        estimate_at: "2026-01-01T17:31:00Z",
        revision: 4,
      }),
    });
    h.clock.now = Date.parse("2026-01-01T17:32:00Z");
    expect(await box()).toMatchObject({
      big_label: null,
      big_text: null,
      countdown_at: null,
      orders: [expect.objectContaining({ status_text: "On the way · running late" })],
    });
  });
});
