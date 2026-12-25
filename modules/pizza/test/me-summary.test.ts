/** The caller's own pizza as For you's cards on the hub's Now (#1557, D18 B; contracts/README.md, Your own things). */
import { describe, expect, it } from "vitest";
import { summaryCards } from "../src/me-summary.js";
import { translator } from "../src/pages/messages.js";
import type { OrderView } from "../src/pages/order-view.js";

const NOW = new Date("2026-11-20T17:00:00Z");
const order = (over: Partial<OrderView>): OrderView =>
  ({
    id: "or_1",
    seq: 1,
    day: "2026-11-20",
    state: "open",
    closes_at: "2026-11-20T17:45:00.000Z",
    estimate_at: null,
    pickup: null,
    placed_at: null,
    arrived_at: null,
    stale: false,
    ...over,
  }) as OrderView;

describe("the caller's pizza as cards", () => {
  it("says where each live order of theirs stands, at its time, linking the order", () => {
    const cards = summaryCards(
      [
        order({ id: "or_1" }),
        order({ id: "or_2", state: "closed" }),
        order({ id: "or_3", state: "placed", placed_at: "2026-11-20T16:40:00.000Z", estimate_at: "2026-11-20T17:15:00.000Z" }), // prettier-ignore
        order({ id: "or_4", state: "placed", placed_at: "2026-11-20T16:40:00.000Z" }),
        order({ id: "or_5", state: "arrived", arrived_at: "2026-11-20T16:55:00.000Z", pickup: "Entrance table" }), // prettier-ignore
      ],
      NOW,
    );
    expect(cards).toEqual([
      { key: "order:or_1", at: "2026-11-20T17:45:00.000Z", title: "Your pizza order", text: "Open · closes then", url: "/pizza/orders/or_1" }, // prettier-ignore
      { key: "order:or_2", at: "2026-11-20T17:45:00.000Z", title: "Your pizza", text: "Closed · being called in", url: "/pizza/orders/or_2" }, // prettier-ignore
      { key: "order:or_3", at: "2026-11-20T17:15:00.000Z", title: "Your pizza", text: "On the way, about 15 min", url: "/pizza/orders/or_3" }, // prettier-ignore
      { key: "order:or_4", at: "2026-11-20T16:40:00.000Z", title: "Your pizza", text: "On the way", url: "/pizza/orders/or_4" }, // prettier-ignore
      { key: "order:or_5", at: "2026-11-20T16:55:00.000Z", title: "Your pizza is here", text: "Collect at Entrance table", url: "/pizza/orders/or_5" }, // prettier-ignore
    ]);
  });

  it("never says about a time gone by, and leaves out what is over or stale", () => {
    const late = order({ state: "placed", placed_at: "2026-11-20T16:00:00.000Z", estimate_at: "2026-11-20T16:50:00.000Z" }); // prettier-ignore
    expect(summaryCards([late], NOW)[0]?.text).toBe("On the way, running late");
    const gone = ["done", "cancelled"].map((state) =>
      order({ state: state as OrderView["state"] }),
    );
    expect(summaryCards([...gone, order({ stale: true })], NOW)).toEqual([]);
  });

  it("speaks the reader's language (#1604, drawing hubfi-390)", () => {
    const placed = order({ state: "placed", placed_at: "2026-11-20T16:40:00.000Z", estimate_at: "2026-11-20T17:15:00.000Z" }); // prettier-ignore
    const here = order({
      state: "arrived",
      arrived_at: "2026-11-20T16:55:00.000Z",
      pickup: "Aula",
    });
    const fi = summaryCards([order({}), placed, here], NOW, translator("fi"));
    expect(fi.map((c) => [c.title, c.text])).toEqual([
      ["Pizzatilauksesi", "Auki · sulkeutuu silloin"],
      ["Pizzasi", "Matkalla, noin 15 min"],
      ["Pizzasi on täällä", "Nouda: Aula"],
    ]);
  });
});
