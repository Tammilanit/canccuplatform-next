/**
 * The header's schedule chips (#1088; r2-style.md, Header: schedule chips): food orders and quiet
 * hours, from 30 minutes before their time until they are done, nearest first. The clock's view
 * carries all that are due; the screen shows two at a time (header-chips.ts).
 */
import { withTenant } from "@lanstage/kit";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { chipsChangeAt, headerChips } from "../src/compose/chips.js";
import { applyFoodEvent } from "../src/compose/food.js";
import type { FoodOrder } from "../src/compose/food.js";
import { viewOf } from "../src/compose/widgets.js";
import type { AgendaItem, ZoneFacts } from "../src/compose/widgets.js";
import { noSources } from "../src/compose/sources.js";
import { refreshZone } from "../src/push/device-state.js";
import { MemoryFanout, MemoryZoneStore } from "../src/push/store.js";
import { DATABASE_URL, call, context, harness, holdMain } from "./helpers.js";
import type { Harness } from "./helpers.js";

const NOW = Date.parse("2026-03-14T20:00:00Z");
const at = (min: number): string => new Date(NOW + min * 60_000).toISOString();
const time = (iso: string | null): string | null => (iso === null ? null : iso.slice(11, 16));

function order(seq: number, over: Partial<FoodOrder>): FoodOrder {
  return {
    id: `o${String(seq)}`,
    seq,
    state: "open",
    pizzeria_name: "Demo Pizzeria",
    target_at: null,
    closes_at: null,
    estimate_at: null,
    pickup: null,
    holder_name: null,
    pizza_count: 4,
    people_count: 3,
    placed_at: null,
    arrived_at: null,
    ...over,
  };
}

function quiet(starts: number, ends: number, over: Partial<AgendaItem> = {}): AgendaItem {
  return {
    id: "q1",
    title: "Quiet hours",
    kind: "quiet_hours",
    starts_at: at(starts),
    ends_at: at(ends),
    delay_minutes: 0,
    location: null,
    visibility: "public",
    zone: null,
    ...over,
  };
}

const chips = (orders: FoodOrder[], items: AgendaItem[] = []) =>
  headerChips({ orders, items, nowMs: NOW, zoneKey: "main", time });

describe("headerChips", () => {
  it("a food order's chip appears 30 min before its time, not earlier", () => {
    expect(chips([order(2, { closes_at: at(31) })])).toEqual([]);
    expect(chips([order(2, { closes_at: at(30) })])).toEqual([
      {
        kind: "food",
        label: "Food",
        text: "Pizza order 2",
        time: `closes ${String(time(at(30)))}`,
        detail: "Demo Pizzeria",
        at: at(30),
      },
    ]);
  });

  it("an order on the way says when it arrives; one here says so until it is done", () => {
    const placed = chips([order(3, { state: "placed", estimate_at: at(10), placed_at: at(-20) })]);
    expect(placed[0]?.time).toBe(`arrives ≈ ${String(time(at(10)))}`);
    const here = chips([order(3, { state: "arrived", arrived_at: at(-5), pickup: "Info desk" })]);
    expect(here[0]).toMatchObject({ time: "here now", detail: "Info desk" });
    // Done and cancelled orders are never read (loadFood); an order long past its time leaves.
    expect(chips([order(3, { state: "placed", estimate_at: at(-200), placed_at: at(-200) })])).toEqual([]); // prettier-ignore
  });

  it("quiet hours: a chip from 30 min before the start until the end, of this zone or none", () => {
    expect(chips([], [quiet(45, 120)])).toEqual([]);
    expect(chips([], [quiet(20, 120)])[0]).toMatchObject({
      kind: "quiet_hours",
      label: "Quiet",
      text: "Quiet hours",
      time: `from ${String(time(at(20)))}`,
    });
    expect(chips([], [quiet(-20, 60)])[0]?.time).toBe(`until ${String(time(at(60)))}`);
    expect(chips([], [quiet(-120, -1)])).toEqual([]);
    expect(chips([], [quiet(10, 60, { zone: "other" })])).toEqual([]);
    expect(chips([], [quiet(10, 60, { visibility: "crew" })])).toEqual([]);
    expect(chips([], [quiet(10, 60, { status: "cancelled" })])).toEqual([]);
    // Another kind is not a chip yet (a per-kind flag is a follow-up, the lead's answer 2).
    expect(chips([], [quiet(10, 60, { kind: "meal" })])).toEqual([]);
  });

  it("nearest first: what runs now, then the soonest", () => {
    const list = chips(
      [order(1, { closes_at: at(25) }), order(2, { closes_at: at(5) })],
      [quiet(-10, 60)],
    );
    expect(list.map((c) => c.text)).toEqual(["Quiet hours", "Pizza order 2", "Pizza order 1"]);
  });
});

// A chip falls due with time alone: the zone is rebuilt then (state.ts, `changes`), or the clock
// kept its old chips until some unrelated rebuild.
describe("chipsChangeAt", () => {
  const change = (orders: FoodOrder[], items: AgendaItem[] = []) =>
    chipsChangeAt(orders, items, NOW, "main");

  it("an open order's close, less the lead", () => {
    expect(change([order(2, { closes_at: at(90) })])).toBe(NOW + 60 * 60_000);
    // Shown already: the next change is when the order changes, not by the clock.
    expect(change([order(2, { closes_at: at(20) })])).toBeNull();
  });

  it("a placed order's estimate, less the lead, then the estimate", () => {
    const placed = (estimate: number) => order(3, { state: "placed", estimate_at: at(estimate), placed_at: at(-5) }); // prettier-ignore
    expect(change([placed(50)])).toBe(NOW + 20 * 60_000);
    expect(change([placed(10)])).toBe(NOW + 10 * 60_000);
  });

  it("quiet hours' start less the lead, the start and the end, of this zone only", () => {
    expect(change([], [quiet(45, 120)])).toBe(NOW + 15 * 60_000);
    expect(change([], [quiet(20, 120)])).toBe(NOW + 20 * 60_000);
    expect(change([], [quiet(-20, 60)])).toBe(NOW + 60 * 60_000);
    expect(change([], [quiet(45, 120, { zone: "other" })])).toBeNull();
    expect(change([], [quiet(45, 120, { status: "cancelled" })])).toBeNull();
  });

  it("the nearest of them all", () => {
    expect(change([order(2, { closes_at: at(90) })], [quiet(45, 120)])).toBe(NOW + 15 * 60_000);
    expect(change([], [])).toBeNull();
  });
});

describe("the clock's view", () => {
  it("carries the chips due, in the event's time zone, and none without food or quiet hours", () => {
    const facts: ZoneFacts = {
      now: new Date(NOW),
      timeZone: "Europe/Helsinki",
      origin: "https://demo.example",
      eventName: "Demo Event",
      logoUrl: null,
      agenda: { current: [], next: [] },
      venue: null,
      ticker: { text: null, until: null, source: null },
      zoneKey: "main",
      food: { orders: [order(2, { closes_at: at(10) })], names: true },
      timeline: [quiet(-10, 60)],
    };
    const view = viewOf("clock", {}, facts) as unknown as {
      chips: { text: string; time: string }[];
    };
    expect(view.chips.map((c) => [c.text, c.time])).toEqual([
      ["Quiet hours", "until 23:00"],
      ["Pizza order 2", "closes 22:10"],
    ]);
    const bareFacts: ZoneFacts = { ...facts };
    delete bareFacts.food;
    delete bareFacts.timeline;
    const bare = viewOf("clock", {}, bareFacts);
    expect(bare).toMatchObject({ chips: [] });
  });
});

describe.skipIf(!DATABASE_URL)("a zone with a chip coming", () => {
  let h: Harness;
  beforeAll(async () => {
    h = await harness();
    await holdMain(h);
    await call(h, "GET", "/api/screen/zones", { session: "admin" });
  });
  afterAll(async () => {
    await h.close();
  });

  function refresher(items: AgendaItem[]) {
    const deps = {
      db: h.db,
      kv: h.kv,
      sources: { ...noSources, agendaDay: () => Promise.resolve(items) },
      settings: { ensure: () => Promise.resolve(), get: (_k: string, f: unknown) => f },
      bundles: { current: "test", available: () => Promise.resolve(["test"]) },
      zones: new MemoryZoneStore(new MemoryFanout()),
      now: () => h.clock.now,
    } as unknown as Parameters<typeof refreshZone>[0];
    return () => withTenant("alpha", () => refreshZone(deps, context("alpha"), "alpha.test", "main")); // prettier-ignore
  }

  it("is rebuilt when the chip falls due, and its version moves then", async () => {
    h.clock.now = NOW;
    const refresh = refresher([quiet(45, 120)]);
    const before = await refresh();
    expect(before?.nextChangeAt).toBe(NOW + 15 * 60_000);
    h.clock.now = NOW + 15 * 60_000;
    const due = await refresh();
    expect(due?.version).toBe((before?.version ?? 0) + 1);
    expect(due?.nextChangeAt).toBe(NOW + 45 * 60_000);
  });

  /** The zone's header holds only the logo, in its own layout and the portrait one. */
  async function logoOnly(): Promise<void> {
    const logo = { widgets: [{ widget: "logo" }] };
    const zone = (await call(h, "GET", "/api/screen/zones/main", { session: "admin" })).json<{
      name: string;
      layout_id: string | null;
      regions: Record<string, unknown>;
      revision: number;
    }>();
    const saved = await call(h, "PUT", "/api/screen/zones/main", {
      session: "admin",
      body: {
        key: "main",
        name: zone.name,
        layout_id: zone.layout_id,
        // Its own layout's header and the portrait one's (regions_by_layout, zone-layouts.test.ts).
        regions: { ...zone.regions, header: logo },
        regions_by_layout: { pulse_portrait: { header: logo } },
        revision: zone.revision,
      },
    });
    expect(saved.statusCode).toBe(200);
  }

  // #1122: only the clock draws the chips, so a zone without one has nothing to rebuild for them.
  it("keeps its version when no box draws a clock: a header of only the logo", async () => {
    await logoOnly();
    h.clock.now = NOW;
    const refresh = refresher([quiet(45, 120)]);
    const before = await refresh();
    expect(before?.nextChangeAt).not.toBe(NOW + 15 * 60_000);
    h.clock.now = NOW + 15 * 60_000;
    const due = await refresh();
    expect(due?.version).toBe(before?.version);
  });

  // The Food box runs late and lets an old order go by the clock too, with or without a clock.
  it("is rebuilt when its Food box's order runs late, with no clock in the zone", async () => {
    await logoOnly();
    h.clock.now = NOW;
    // Pizza's Order as its event carries it, placed 20 min ago and due in 40.
    const placed = { id: "o7", seq: 7, state: "placed", pizzeria: { name: "Demo Pizzeria" }, placed_at: at(-20), estimate_at: at(40), revision: 1 }; // prettier-ignore
    const event = { id: "e7", type: "pizza.order.placed", version: 1, time: at(-20), source: "pizza", tenant: "alpha", data: { order: placed } }; // prettier-ignore
    await withTenant("alpha", () => applyFoodEvent(h.db, event));
    const refresh = refresher([]);
    const before = await refresh();
    expect(before?.nextChangeAt).toBe(NOW + 40 * 60_000);
    h.clock.now = NOW + 40 * 60_000;
    const late = await refresh();
    expect(late?.version).toBe((before?.version ?? 0) + 1);
    // And again when it leaves, 3 h after it was placed: a minute before, nothing else is left.
    h.clock.now = NOW + 159 * 60_000;
    const still = await refresh();
    expect(still?.nextChangeAt).toBe(NOW + 160 * 60_000);
    h.clock.now = NOW + 160 * 60_000;
    const gone = await refresh();
    expect(gone?.version).toBe((still?.version ?? 0) + 1);
  });
});

// How early a chip shows is the event's `chip_lead_minutes` (#1486); 30 min when not set.
describe("the chips' lead", () => {
  it("a longer lead shows a chip sooner, and the zone is rebuilt at the new lead", () => {
    const hour = 60 * 60_000;
    const later = [order(2, { closes_at: at(45) })];
    expect(headerChips({ orders: later, items: [], nowMs: NOW, zoneKey: "main", time })).toEqual([]); // prettier-ignore
    expect(headerChips({ orders: later, items: [], nowMs: NOW, zoneKey: "main", time, leadMs: hour })).toHaveLength(1); // prettier-ignore
    expect(headerChips({ orders: [], items: [quiet(20, 60)], nowMs: NOW, zoneKey: "main", time, leadMs: 10 * 60_000 })).toEqual([]); // prettier-ignore
    expect(chipsChangeAt([order(2, { closes_at: at(90) })], [], NOW, "main", hour)).toBe(NOW + 30 * 60_000); // prettier-ignore
  });
});
