/**
 * Pizza is here names no holder while the event's `food_holder_names` is off (L8; contracts/
 * screen.md, food_status): Moments' poster carries the order's holder, Screen drops it (#1184).
 */
import { describe, expect, it } from "vitest";
import { overrideOf } from "../src/compose/claims.js";
import type { Override } from "../src/compose/claims.js";
import { foodClaim } from "../src/compose/food-view.js";
import type { ZoneFacts } from "../src/compose/widgets.js";

const NOW = new Date("2026-12-11T18:00:00Z");

function facts(names: boolean): ZoneFacts {
  return {
    now: NOW,
    timeZone: "Europe/Helsinki",
    origin: "https://demo.example",
    eventName: "Demo Event",
    logoUrl: null,
    agenda: { current: [], next: [] },
    venue: null,
    ticker: { text: null, until: null, source: null },
    food: { orders: [], names },
  };
}

function here(): Override {
  const o = overrideOf({
    id: "ov_here",
    kind: "block",
    zones: [],
    rank: 80,
    template: "announcement",
    source: { module: "pizza", event_id: null, ref: "po_1" },
    content: { title: "Pizza is here", body: "Order 2 · Collect at Entrance table", level: "important", pizza_count: 3, people_count: 4, holder_name: "Nova" }, // prettier-ignore
    starts_at: NOW.toISOString(),
    regions: ["full"],
  });
  if (o === null) throw new Error("bad override");
  return o;
}

describe("Pizza is here and the holder's name", () => {
  it("drops the holder from the poster while the names setting is off", () => {
    expect(foodClaim(here(), facts(false)).content.holder_name).toBeNull();
  });

  it("keeps the holder while it is on, the rest as Moments sent it", () => {
    const o = foodClaim(here(), facts(true));
    expect(o.content).toMatchObject({
      holder_name: "Nova",
      pizza_count: 3,
      title: "Pizza is here",
    });
  });
});
