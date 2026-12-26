/**
 * The zone's pool (contracts/screen.md, The pool; #923 D4–D8, D12): fit, the order, the moment's
 * weights, which boxes take the pool, pins and determinism.
 */
import { describe, expect, it } from "vitest";
import { buildRegions } from "../src/compose/build.js";
import type { BuildInput, RegionView, ZoneSetup } from "../src/compose/build.js";
import { BUILT_IN_LAYOUTS } from "../src/compose/layouts.js";
import type { Layout } from "../src/compose/layouts.js";
import { POOL, boxPixels, fits } from "../src/compose/pool.js";
import { poolOrder } from "../src/compose/pool-order.js";
import { weightOf } from "../src/compose/pool-weights.js";
import type { WeightInputs } from "../src/compose/pool-weights.js";
import type { ZoneFacts } from "../src/compose/widgets.js";

const layout = (id: string): Layout => BUILT_IN_LAYOUTS.find((l) => l.id === id) as Layout;
const box = (layoutId: string, id: string) => {
  const l = layout(layoutId);
  return boxPixels(l.regions.find((r) => r.id === id)?.area as never, l);
};
const fitting = (layoutId: string, id: string): string[] =>
  POOL.filter((p) => fits(p, box(layoutId, id))).map((p) => p.widget);

describe("fit", () => {
  it("gives each built-in box the widgets its size suits", () => {
    expect(fitting("pulse", "hero")).toEqual(expect.arrayContaining(["playlist", "bracket"]));
    expect(fitting("pulse", "rail")).toContain("leaderboard");
    expect(fitting("pulse", "rail")).not.toContain("playlist");
    expect(fitting("pulse", "rail")).not.toContain("bracket");
    expect(fitting("dashboard", "online")).toContain("photo");
    expect(fitting("dashboard", "online")).not.toContain("bracket");
    expect(fitting("hero", "rail")).toEqual([]);
    expect(fitting("pulse_portrait", "right_now")).toEqual([
      "agenda_now",
      "food_status",
      "tournament_progress",
      "stats",
      "voice_rooms",
    ]);
  });
});

const w = (index: number, kind: string, weight = 1) => ({ index, kind, weight });

describe("the order", () => {
  it("brings a weight of 2 twice a cycle, never back to back", () => {
    const order = poolOrder([w(0, "a", 2), w(1, "b"), w(2, "c"), w(3, "d")], "main:hero");
    expect(order.filter((i) => i === 0)).toHaveLength(2);
    expect(order).toHaveLength(5);
    const wrapped = [...order, order[0]];
    for (let i = 1; i < wrapped.length; i++) expect(wrapped[i]).not.toBe(wrapped[i - 1]);
  });

  it("never puts two of a kind back to back where another kind can come between", () => {
    const entries = [w(0, "games"), w(1, "games"), w(2, "people"), w(3, "schedule")];
    for (const seed of ["main:hero", "main:rail", "hall:voice", "x:y"]) {
      const kinds = poolOrder(entries, seed).map((i) => entries[i]?.kind);
      const wrapped = [...kinds, kinds[0]];
      for (let i = 1; i < wrapped.length; i++) expect(wrapped[i]).not.toBe(wrapped[i - 1]);
    }
  });

  it("leaves out a weight of 0, starts each box at a place of its own, and repeats itself", () => {
    const entries = [w(0, "a"), w(1, "b"), w(2, "c"), w(3, "d"), w(4, "e", 0)];
    expect(poolOrder(entries, "main:hero")).not.toContain(4);
    const starts = new Set(
      ["main:hero", "main:rail", "main:voice", "main:online"].map((s) => poolOrder(entries, s)[0]),
    );
    expect(starts.size).toBeGreaterThan(1);
    expect(poolOrder(entries, "main:rail")).toEqual(poolOrder(entries, "main:rail"));
  });
});

const NOW = new Date("2026-03-14T18:00:00Z");
const inputs = (over: Partial<WeightInputs> = {}): WeightInputs => ({
  now: NOW,
  hypePhase: null,
  phase: "build_up",
  nextStarts: [],
  closes: [],
  home: [],
  exclude: [],
  ...over,
});

describe("the moment's weights", () => {
  it("raises the tournament as the hype builds, and more while it is live", () => {
    expect(weightOf("leaderboard", "leaderboard", inputs())).toBe(1);
    expect(weightOf("bracket", "bracket", inputs({ hypePhase: "building" }))).toBe(2);
    expect(weightOf("leaderboard", "leaderboard", inputs({ hypePhase: "live" }))).toBe(3);
    expect(weightOf("countdown:highlight", "countdown", inputs({ hypePhase: "live" }))).toBe(3);
    expect(weightOf("photo", "photo", inputs({ hypePhase: "live" }))).toBe(1);
  });

  it("raises the coming hours within 2 hours of an item and food within 30 minutes of a close", () => {
    const soon = "2026-03-14T19:30:00Z";
    const later = "2026-03-14T20:30:00Z";
    expect(weightOf("agenda_timeline", "agenda_timeline", inputs({ nextStarts: [soon] }))).toBe(2);
    expect(weightOf("agenda_timeline", "agenda_timeline", inputs({ nextStarts: [later] }))).toBe(1);
    expect(
      weightOf("food_status", "food_status", inputs({ closes: ["2026-03-14T18:20:00Z"] })),
    ).toBe(2);
    expect(weightOf("food_status", "food_status", inputs({ closes: [soon] }))).toBe(1);
  });

  it("raises Today in numbers at wind-down and a box's own picks; excludes are 0; at most 3", () => {
    expect(weightOf("today_numbers", "today_numbers", inputs({ phase: "wind_down" }))).toBe(2);
    expect(weightOf("stats", "stats", inputs({ home: ["stats"] }))).toBe(2);
    expect(weightOf("photo", "photo", inputs({ exclude: ["photo"] }))).toBe(0);
    expect(
      weightOf("leaderboard", "leaderboard", inputs({ home: ["leaderboard"], hypePhase: "live" })),
    ).toBe(3);
  });
});

const facts = (over: Partial<ZoneFacts> = {}): ZoneFacts => ({
  now: NOW,
  timeZone: "UTC",
  origin: "https://demo.example",
  eventName: "Demo Event",
  logoUrl: null,
  agenda: {
    current: [],
    next: [
      {
        id: "a",
        title: "Demo Cup",
        kind: "tournament",
        starts_at: "2026-03-14T19:00:00Z",
        ends_at: null,
        delay_minutes: 0,
        location: null,
        visibility: "public",
      },
    ],
  },
  venue: null,
  ticker: { text: null, until: null, source: null },
  stats: { members: 300, online: 120, in_voice: 30 },
  ...over,
});

function build(zone: Partial<ZoneSetup> = {}, over: Partial<BuildInput> = {}): RegionView[] {
  return buildRegions({
    zone: { key: "main", layoutId: null, regions: {}, hubQr: "rotate", ...zone },
    windowLayoutId: null,
    themeLayouts: [],
    portrait: false,
    facts: facts(),
    ...over,
  }).regions.filter((r) => !r.id.startsWith("_"));
}
const played = (r: RegionView | undefined) => (r?.order ?? []).map((i) => r?.widgets[i]?.widget);
const regionOf = (regions: RegionView[], id: string) => regions.find((r) => r.id === id);

describe("which boxes take the pool", () => {
  it("fills a new zone's hero and rail from the pool, by the Director, a share each", () => {
    const regions = build();
    const rail = regionOf(regions, "rail");
    expect(rail?.rotation).toBe("director");
    expect(played(rail)).toContain("agenda_now");
    // One widget in one box only (#977): the rail's run of show is not the hero's too.
    const hero = played(regionOf(regions, "hero"));
    expect(hero).toContain("countdown");
    expect(hero).not.toContain("agenda_now");
    // Right now is never a hero turn (#1105): the rail plays it.
    expect(hero).not.toContain("stats");
    expect(played(rail)).toContain("stats");
  });

  it("skips Right now while all its counts are 0, so the Pulse rail plays another widget", () => {
    const zero = facts({ stats: { members: 0, online: 0, in_voice: 0, checked_in: 0 } });
    for (const f of [zero, facts({ stats: null })]) {
      const rail = regionOf(build({}, { facts: f }), "rail");
      expect(played(rail)).not.toContain("stats");
      expect(played(rail).length).toBeGreaterThan(0);
    }
    const one = build({}, { facts: facts({ stats: { online: 0, in_voice: 0, checked_in: 1 } }) });
    const both = [...played(regionOf(one, "rail")), ...played(regionOf(one, "hero"))];
    expect(both).toContain("stats");
  });

  // #980: the demo's entrance zone sets only its hero's check-in QR, and its rail was bare
  // background above the Wi-Fi. The rail takes the pool and, with nothing live, its logo.
  it("never leaves a zone's rail bare when the zone sets only its hero", () => {
    const entrance: Partial<ZoneSetup> = { key: "entrance", regions: { hero: { widgets: [{ widget: "checkin_qr" }], idle: "next" } } }; // prettier-ignore
    const quiet = facts({ agenda: { current: [], next: [] }, stats: null });
    for (const f of [facts(), quiet]) {
      const rail = regionOf(build(entrance, { facts: f }), "rail");
      expect(rail?.widgets.length).toBeGreaterThan(0);
      expect(rail?.idle).toBe("logo");
    }
    expect(played(regionOf(build(entrance), "rail"))).toContain("agenda_now");
  });

  it("leaves the header, the ticker, the venue rail and Ambient their own lists", () => {
    const regions = build();
    expect(regionOf(regions, "venue_rail")?.widgets.map((x) => x.widget)).not.toContain("stats");
    const ambient = build({ layoutId: "ambient" });
    expect(regionOf(ambient, "hero")?.widgets.map((x) => x.widget)).toEqual(["clock", "playlist"]);
  });

  it("keeps a box's own list, which wins over the pool", () => {
    const regions = build({ regions: { rail: { widgets: [{ widget: "agenda_now" }] } } });
    expect(regionOf(regions, "rail")?.widgets.map((x) => x.widget)).toEqual(["agenda_now"]);
  });

  it("shows a pin while it has something, and the pool while it is empty", () => {
    const pinned = build({ regions: { rail: { pin: { widget: "agenda_now" } } } });
    expect(regionOf(pinned, "rail")?.widgets.map((x) => x.widget)).toEqual(["agenda_now"]);
    const empty = build({ regions: { rail: { pin: { widget: "leaderboard" } } } });
    expect(regionOf(empty, "rail")?.widgets.length).toBeGreaterThan(1);
  });

  it("leaves out what the zone excludes, on every layout", () => {
    const regions = build({ poolExclude: ["agenda_now"] }, { windowLayoutId: "dashboard" });
    for (const r of regions) expect(played(r)).not.toContain("agenda_now");
  });

  it("gives the same order to two composes of one zone", () => {
    expect(build().map((r) => r.order)).toEqual(build().map((r) => r.order));
  });

  it("lets a Dashboard box of statistics wait unless the pool has a widget to spare for it", () => {
    const bare = facts({ stats: null, agenda: { current: [], next: [] } });
    const waiting = build({ layoutId: "dashboard" }, { facts: bare }).map((r) => r.id);
    expect(waiting).not.toContain("online");
    // Three live widgets (now and next, the run of show, Right now) for the hero, the rail and
    // Right now: none to spare, so the other statistics boxes still wait.
    expect(build({ layoutId: "dashboard" }).map((r) => r.id)).not.toContain("online");
  });

  it("counts tonight's highlight and the next countdown as one widget to spare", () => {
    // A screen shows one countdown at a time (player/src/pool-place.ts, D11), so a second
    // countdown spares no widget: Online taking it would leave the rail on its logo.
    const next = facts().agenda?.next[0] ?? null;
    const ids = build({ layoutId: "dashboard" }, { facts: facts({ highlight: next }) }).map(
      (r) => r.id,
    );
    expect(ids).toContain("rail");
    expect(ids).not.toContain("online");
  });

  it("lets a statistics box with no share of the pool give its cells to its neighbour", () => {
    // Four live widgets for six boxes (#977), the coming hours inside the run of show (#1088): the
    // hero fills the waiting boxes' cells; no box shows its logo all evening.
    const next = facts().agenda?.next ?? [];
    const regions = build({ layoutId: "dashboard" }, { facts: facts({ timeline: next }) });
    expect(played(regionOf(regions, "rail"))).toContain("agenda_now");
    const ids = regions.map((r) => r.id);
    for (const id of ["voice", "top_games", "online"]) expect(ids).not.toContain(id);
    expect(regionOf(regions, "hero")?.area).toMatchObject({ columns: 8, rows: 10 });
  });
});
