/**
 * Food claims as Screen draws them (#1184): Pizza is here names no holder while the event's
 * `food_holder_names` is off (L8; contracts/screen.md, food_status), and the food order's last
 * call takes the takeover arc (decision 2) whatever its length.
 */
import { describe, expect, it } from "vitest";
import { overrideOf } from "../src/compose/claims.js";
import type { Override } from "../src/compose/claims.js";
import { DEFAULT_HOLDS } from "../src/compose/arc.js";
import { foodArcTurn, foodClaim } from "../src/compose/food-view.js";
import type { ZoneFacts } from "../src/compose/widgets.js";

const NOW = new Date("2026-12-11T18:00:00Z");

function facts(names: boolean, now = NOW, holds = DEFAULT_HOLDS): ZoneFacts {
  return {
    now,
    holds,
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

const MIN = 60_000;
const after = (ms: number) => new Date(NOW.getTime() + ms);

/** The `pizza` rule's last call, from NOW to its close `minutes` later, in the rule's regions. */
function lastCall(minutes: number): Override {
  const o = overrideOf({
    id: "ov_last",
    kind: "block",
    zones: [],
    rank: 55,
    template: "pizza_placed",
    source: { module: "pizza", event_id: null, ref: "po_1" },
    content: { title: "Last call", stage: "last_call", state: "open", seq: 2, pizzeria_name: "Demo Pizzeria", closes_at: after(minutes * MIN).toISOString() }, // prettier-ignore
    starts_at: NOW.toISOString(),
    regions: ["hero", "venue_rail", "ticker"],
  });
  if (o === null) throw new Error("bad override");
  return o;
}

describe("the food order's last call", () => {
  it("a 30-minute last call: full for its opening, the rule's regions, then the final stretch", () => {
    const o = lastCall(30);
    const regions = (ms: number, holds = DEFAULT_HOLDS) => foodClaim(o, facts(true, after(ms), holds)).regions; // prettier-ignore
    // The whole screen first, then the rule's own regions under a higher claim.
    const fullFirst = ["full", "hero", "venue_rail", "ticker"];
    expect(regions(30_000)).toEqual(fullFirst);
    expect(regions(10 * MIN)).toEqual(["hero", "venue_rail", "ticker"]);
    expect(regions(27 * MIN)).toEqual(fullFirst);
    // Both stages off: never the whole screen.
    const off = { ...DEFAULT_HOLDS, openingMs: 0, finalMs: 0 };
    for (const ms of [0, 10 * MIN, 29 * MIN]) expect(regions(ms, off)).toEqual(["hero", "venue_rail", "ticker"]); // prettier-ignore
    // The zone is built again at each turn.
    expect(foodArcTurn([o], facts(true, after(30_000)))).toBe(NOW.getTime() + 90_000);
    expect(foodArcTurn([o], facts(true, after(10 * MIN)))).toBe(NOW.getTime() + 25 * MIN);
  });

  it("a 5-minute last call is no longer than both stages: full screen to its close", () => {
    const o = lastCall(5);
    for (const ms of [0, 2 * MIN, 4 * MIN]) expect(foodClaim(o, facts(true, after(ms))).regions).toEqual(["full", "hero", "venue_rail", "ticker"]); // prettier-ignore
  });

  it("leaves the order's other moments in their regions", () => {
    const open = { ...lastCall(30), content: { ...lastCall(30).content, stage: "open", title: "Pizza order open" } }; // prettier-ignore
    expect(foodClaim(open, facts(true, after(30_000))).regions).toEqual(["hero", "venue_rail", "ticker"]); // prettier-ignore
    expect(foodArcTurn([open], facts(true))).toBeNull();
  });
});
