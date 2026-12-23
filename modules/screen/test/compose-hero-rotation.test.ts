import { describe, expect, it } from "vitest";
import { buildRegions } from "../src/compose/build.js";
import type { BuildInput, RegionView } from "../src/compose/build.js";
import type { FoodOrder } from "../src/compose/food.js";
import { BUILT_IN_LAYOUTS } from "../src/compose/layouts.js";
import { viewOf } from "../src/compose/widgets.js";
import type { AgendaItem, ZoneFacts } from "../src/compose/widgets.js";
import { zoneInput } from "../src/zone-input.js";

// A living screen, part A (issue #787, docs/plans/issue-787.md D1–D4): the idle rotation's items,
// the organiser's order and switches, 45 s turns, and the hero items' view-models.
const NOW = Date.parse("2026-03-14T18:10:00Z");

const item = (id: string, title: string, starts: string, ends: string | null, over = {}) =>
  ({
    id,
    title,
    kind: "tournament",
    starts_at: starts,
    ends_at: ends,
    delay_minutes: 0,
    location: "Main stage",
    visibility: "public",
    status: "scheduled",
    zone: null,
    ...over,
  }) as AgendaItem;

const order = (over: Partial<FoodOrder> = {}): FoodOrder => ({
  id: "po_1",
  seq: 3,
  state: "open",
  pizzeria_name: "Demo Pizzeria",
  target_at: "2026-03-14T18:30:00Z",
  closes_at: "2026-03-14T18:30:00Z",
  estimate_at: null,
  pickup: null,
  holder_name: null,
  pizza_count: 9,
  people_count: 6,
  placed_at: null,
  arrived_at: null,
  ...over,
});

function facts(over: Partial<ZoneFacts> = {}): ZoneFacts {
  return {
    now: new Date(NOW),
    timeZone: "UTC",
    origin: "https://demo.example",
    eventName: "Demo Event",
    logoUrl: null,
    agenda: { current: [], next: [] },
    venue: null,
    ticker: { text: null, until: null, source: null },
    ...over,
  };
}

// Held on Pulse: since #1496 a zone with no layout lives, and these tests read Pulse's hero.
const input = (regions: Record<string, Record<string, unknown>> = {}): BuildInput => ({
  zone: { key: "main", layoutId: "pulse", regions },
  windowLayoutId: null,
  themeLayouts: [],
  portrait: false,
  facts: facts(),
});

const hero = (regions: Record<string, Record<string, unknown>> = {}): RegionView => {
  const found = buildRegions(input(regions)).regions.find((r) => r.id === "hero");
  if (found === undefined) throw new Error("no hero");
  return found;
};

describe("the idle rotation's items (D1, D4)", () => {
  // The coming hours left the hero for the run of show's Hours page (#1088), Right now too (#1105).
  const PO_ITEMS = ["countdown", "food_status", "leaderboard", "now_playing", "photo", "playlist"];

  it("gives every built-in hero the PO's items in the PO's order", () => {
    for (const id of ["pulse", "dashboard", "hero", "split", "pulse_portrait"]) {
      const layout = BUILT_IN_LAYOUTS.find((l) => l.id === id);
      const region = layout?.regions.find((r) => r.id === "hero");
      expect(
        region?.widgets.map((w) => w.widget),
        id,
      ).toEqual(PO_ITEMS);
      expect(region?.rotate_seconds, id).toBe(45);
    }
  });

  it("turns every 45 s on a built-in hero, unless the zone sets its own time", () => {
    expect(hero().widgets.every((w) => w.dwell_seconds === 45)).toBe(true);
    expect(hero({ hero: { dwell_seconds: 30 } }).widgets.every((w) => w.dwell_seconds === 30)).toBe(
      true,
    );
  });

  it("plays the built-in items that have something in the PO's order, skipping the empty ones", () => {
    const f = facts({
      agenda: { current: [], next: [item("a1", "Semi-finals", "2026-03-14T19:30:00Z", null)] },
      timeline: [item("a1", "Semi-finals", "2026-03-14T19:30:00Z", "2026-03-14T21:00:00Z")],
      food: { orders: [order()], names: false },
      stats: { members: 40, online: 12, in_voice: 3 },
    });
    const regions = buildRegions({ ...input(), facts: f }).regions;
    const played = (id: string) => {
      const r = regions.find((x) => x.id === id);
      return r?.order.map((i) => r.widgets[i]?.widget) ?? [];
    };
    const types = played("hero");
    // The PO's items are the hero's own picks, twice a cycle among the pool (#923 D7), each in
    // the hero or, as its share of the pool, the rail (#977); the empty ones are skipped. The
    // coming hours are the run of show's Hours page (#1088).
    for (const own of ["countdown", "food_status", "stats"]) {
      const inHero = types.filter((t) => t === own).length;
      expect(inHero === 2 || (inHero === 0 && played("rail").includes(own)), own).toBe(true);
    }
    expect(types.length).toBeGreaterThan(0);
    expect(types).not.toContain("photo");
    const rail = regions.find((x) => x.id === "rail");
    expect(rail?.widgets.find((w) => w.widget === "agenda_now")?.view.hours).toBeTruthy();
  });
});

describe("the organiser's order and switches (D3)", () => {
  const own = [
    { widget: "stats" },
    { widget: "countdown" },
    { widget: "ticker", enabled: false },
    { widget: "clock" },
  ];
  const f = facts({
    agenda: { current: [], next: [item("a1", "Semi-finals", "2026-03-14T19:30:00Z", null)] },
    stats: { members: 40, online: 12, in_voice: 3 },
    ticker: { text: "Welcome", until: null, source: null },
  });

  it("plays the zone's own hero list in the zone's order, not the Director's type order", () => {
    const region = buildRegions({ ...input({ hero: { widgets: own } }), facts: f }).regions.find(
      (r) => r.id === "hero",
    );
    expect(region?.rotation).toBe("director");
    // Its `stats` is never a hero turn (#1105): the next item plays.
    expect(region?.order.map((i) => region.widgets[i]?.widget)).toEqual(["countdown", "clock"]);
  });

  it("keeps a switched-off item in its place, skipped as an empty one is", () => {
    const region = buildRegions({ ...input({ hero: { widgets: own } }), facts: f }).regions.find(
      (r) => r.id === "hero",
    );
    expect(region?.widgets.map((w) => w.widget)).toEqual(["stats", "countdown", "ticker", "clock"]);
    expect(region?.widgets[2]?.enabled).toBe(false);
    expect(region?.order).not.toContain(2);
  });

  it("takes `enabled` as a widget setting and refuses anything but true or false", () => {
    const zone = (widgets: unknown[]) => ({
      key: "main",
      name: "Main",
      regions: { hero: { widgets } },
    });
    expect(zoneInput(zone([{ widget: "stats", enabled: false }])).regions.hero).toEqual({
      widgets: [{ widget: "stats", enabled: false }],
    });
    expect(() => zoneInput(zone([{ widget: "stats", enabled: "no" }]))).toThrow(/enabled/);
  });
});

describe("the food item in the hero (D1, D9)", () => {
  it("gives an open order its join link and QR, and the first order's time to count down to", () => {
    const view = viewOf("food_status", {}, facts({ food: { orders: [order()], names: false } }));
    expect((view.orders as Record<string, unknown>[])[0]?.join_url).toBe(
      "https://demo.example/pizza/orders/po_1",
    );
    expect(view.join).toMatchObject({
      url: "https://demo.example/pizza/orders/po_1",
      label: "Join the order",
    });
    expect((view.join as { image_url: string }).image_url).toMatch(/^data:image\/svg/);
    expect(view.countdown_at).toBe("2026-03-14T18:30:00Z");
  });

  it("counts down to the estimate once called in, with no join link", () => {
    const placed = order({
      state: "placed",
      placed_at: "2026-03-14T18:00:00Z",
      estimate_at: "2026-03-14T18:45:00Z",
    });
    const view = viewOf("food_status", {}, facts({ food: { orders: [placed], names: false } }));
    expect((view.orders as Record<string, unknown>[])[0]?.join_url).toBeNull();
    expect(view.join).toBeNull();
    expect(view.countdown_at).toBe("2026-03-14T18:45:00Z");
  });
});

describe("the slideshow's turn (D6a)", () => {
  const playlist = (run: number | null) => ({
    item: {
      kind: "image" as const,
      url: "/api/screen/files/a.png",
      slide_urls: [],
      started_at: "2026-03-14T18:09:00Z",
      offset_seconds: 0,
      duration_seconds: 10,
      muted: true,
    },
    next_item: null,
    run_seconds: run,
  });
  const dwellOf = (run: number | null) =>
    buildRegions({ ...input(), facts: facts({ playlist: playlist(run) }) })
      .regions.find((r) => r.id === "hero")
      ?.widgets.find((w) => w.widget === "playlist")?.dwell_seconds;

  it("lasts one run of the playlist in the hero, at most 5 minutes", () => {
    expect(dwellOf(200)).toBe(200);
    expect(dwellOf(900)).toBe(300);
    expect(dwellOf(3)).toBe(5);
  });

  it("takes the hero's turn while the run is unknown", () => {
    expect(dwellOf(null)).toBe(45);
  });

  // A break's view has no run (contracts/screen.md, playlist), but the zone's own playlist still
  // runs on after it: its turn keeps that length, so the run's boundaries never jump.
  it("keeps the zone's own run while a break plays", () => {
    const dwell = buildRegions({
      ...input(),
      facts: facts({ playlist: playlist(null), playlistRun: 200 }),
    })
      .regions.find((r) => r.id === "hero")
      ?.widgets.find((w) => w.widget === "playlist")?.dwell_seconds;
    expect(dwell).toBe(200);
  });
});

describe("one place for the rotation's items (D7, addition of 2026-11-26)", () => {
  const played = (f: ZoneFacts, zone: Partial<BuildInput["zone"]>, id = "hero") => {
    const region = buildRegions({
      ...input(),
      zone: { ...input().zone, ...zone },
      facts: f,
    }).regions.find((r) => r.id === id);
    return region?.order.map((i) => region.widgets[i]?.widget);
  };
  const counted = facts({
    agenda: { current: [], next: [item("a1", "Semi-finals", "2026-03-14T19:30:00Z", null)] },
    stats: { checked_in: 164 },
  });

  // Right now takes the pool now (#923), so it never plays its numbers alone: the screen's
  // one widget once (player/src/pool-place.ts) keeps the two apart instead.
  it("lets the Dashboard's Right now box play its numbers as its own pick among the pool", () => {
    expect(played(counted, { layoutId: "dashboard" }, "right_now")).toContain("stats");
    expect(played(counted, { layoutId: "dashboard" })).toContain("countdown");
  });

  it("keeps Right now's numbers on the Pulse, in the rail, never the hero (#1105)", () => {
    expect(played(counted, { layoutId: "pulse" })).toContain("countdown");
    expect(played(counted, { layoutId: "pulse" })).not.toContain("stats");
    expect(played(counted, { layoutId: "pulse" }, "rail")).toContain("stats");
  });

  it("keeps the hero's food item when a box shows only food: the food box steps aside", () => {
    const f = facts({ food: { orders: [order()], names: false } });
    const zone = {
      layoutId: "pulse",
      regions: { venue_rail: { widgets: [{ widget: "food_status" }] } },
    };
    expect(played(f, zone, "venue_rail")).toEqual(["food_status"]);
    expect(played(f, zone)).toContain("food_status");
  });

  // Standings are one source per tournament (#1495, D9; #1514): another tournament's are no repeat.
  it("keeps the hero's standings beside a box of another tournament's standings alone", () => {
    const board = (id: string) => ({ title: `${id} standings`, tournament_id: id, rows: [{ rank: 1, name: "Demo Ada", points: 9, is_finalist: false }] }); // prettier-ignore
    const part = (id: string) => ({ id, name: id, leaderboard: board(id), bracket: null, progress: null, finalists: null }); // prettier-ignore
    const tourney = { phase: null, bracket: null, leaderboard: board("tn_demo"), progress: null, finalists: null, changes_at: null, tournaments: [part("tn_demo"), part("tn_kids")] }; // prettier-ignore
    const f = facts({ tourney });
    const only = (props: Record<string, unknown>) => ({ layoutId: "pulse", regions: { venue_rail: { widgets: [{ widget: "leaderboard", props }] } } }); // prettier-ignore
    expect(played(f, only({ tournament_id: "tn_kids" }), "venue_rail")).toEqual(["leaderboard"]);
    expect(played(f, only({ tournament_id: "tn_kids" }))).toContain("leaderboard");
    // The same tournament's, or the read's own, still leaves the hero to skip them.
    expect(played(f, only({ tournament_id: "tn_demo" }))).not.toContain("leaderboard");
    expect(played(f, only({}))).not.toContain("leaderboard");
  });
});
