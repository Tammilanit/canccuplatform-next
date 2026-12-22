/**
 * Each pool box's own share of the live pool (contracts/screen.md, The pool, Shares; #977): one
 * widget in one box only, decided by compose, and a box with no share gives its room away.
 */
import { describe, expect, it } from "vitest";
import { buildRegions } from "../src/compose/build.js";
import type { RegionView } from "../src/compose/build.js";
import { poolShares } from "../src/compose/pool-share.js";
import { shownAt } from "../player/src/rotation.js";
import { ALL_LIVE, botHours, liveFacts } from "./pool-facts.js";
import type { LiveType } from "./pool-facts.js";

const POOLED = new Set(["hero", "online", "voice", "top_games", "right_now", "rail"]);

function dashboard(live: readonly LiveType[], layoutId = "dashboard"): RegionView[] {
  return buildRegions({
    zone: { key: "main", layoutId, regions: {} },
    windowLayoutId: null,
    themeLayouts: [],
    portrait: false,
    facts: liveFacts(live),
  }).regions.filter((r) => !r.id.startsWith("_"));
}
const played = (r: RegionView) => new Set(r.order.map((i) => r.widgets[i]?.widget ?? ""));
const pooled = (regions: RegionView[]) => regions.filter((r) => POOLED.has(r.id));

describe("the pool's shares", () => {
  it.each([3, 4, 6, 8])("gives each of %i live widgets to one Dashboard box only", (n) => {
    const regions = pooled(dashboard(ALL_LIVE.slice(0, n)));
    const seen: string[] = [];
    for (const r of regions) {
      expect(played(r).size, r.id).toBeGreaterThan(0);
      seen.push(...played(r));
    }
    expect(seen.sort()).toEqual([...new Set(seen)].sort());
  });

  it("never deals a plain list into the hero, which plays only its features (#1088, F)", () => {
    // Whatever is live, the lists go to the boxes they suit (contracts/screen.md, The hero's
    // features): with nothing else, the hero waits rather than play them.
    // Every set of up to three live widgets: few, so the hero has room left over to fill.
    const sets = Array.from({ length: 2 ** ALL_LIVE.length - 1 }, (_, m) => ALL_LIVE.filter((_, i) => ((m + 1) >> i) & 1)).filter((x) => x.length <= 3); // prettier-ignore
    for (const live of sets) {
      const hero = dashboard(live).find((r) => r.id === "hero");
      for (const t of ["voice_rooms", "top_games", "activity_graph"]) expect(hero === undefined ? new Set() : played(hero), `${live.join()}: ${t}`).not.toContain(t); // prettier-ignore
    }
  });

  it("plays every live widget somewhere, its own box's pick there first", () => {
    const regions = dashboard(ALL_LIVE);
    const all = new Set(pooled(regions).flatMap((r) => [...played(r)]));
    // The coming hours are the run of show's Hours page (#1088), no turn of their own.
    for (const t of ALL_LIVE.filter((x) => x !== "agenda_timeline")) expect(all, t).toContain(t);
    const box = (id: string) => regions.find((r) => r.id === id) as RegionView;
    expect(played(box("voice"))).toContain("voice_rooms");
    expect(played(box("top_games"))).toContain("top_games");
    expect(played(box("right_now"))).toContain("stats");
    expect(played(box("online"))).toContain("activity_graph");
  });

  it("lets a box with no share wait and hand its cells to its neighbour", () => {
    // Four live widgets, the coming hours inside the run of show (#1088), for six boxes: the hero
    // fills the waiting boxes' cells, Right now takes Voice's place; never a box on its logo.
    const regions = dashboard(["countdown", "agenda_now", "agenda_timeline", "stats"]);
    const ids = regions.map((r) => r.id);
    for (const id of ["voice", "top_games", "online"]) expect(ids).not.toContain(id);
    const area = (id: string) => regions.find((r) => r.id === id)?.area;
    expect(area("hero")).toMatchObject({ column: 1, columns: 8, rows: 10 });
    expect(area("right_now")).toMatchObject({ column: 9, row: 2, rows: 5 });
    for (const r of pooled(regions)) expect(played(r).size, r.id).toBeGreaterThan(0);
  });

  it("keeps a box with no share drawn when no box can take its cells", () => {
    // Nothing live at all: the rail stays beside the grown hero rather than leave a hole.
    const ids = dashboard([]).map((r) => r.id);
    expect(ids).toContain("hero");
    expect(ids).toContain("rail");
  });

  it("gives the Pulse's hero and rail shares of their own", () => {
    const regions = dashboard(["countdown", "agenda_now", "stats", "agenda_timeline"], "pulse");
    const hero = played(regions.find((r) => r.id === "hero") as RegionView);
    const rail = played(regions.find((r) => r.id === "rail") as RegionView);
    expect(rail).toContain("agenda_now");
    expect([...hero].filter((t) => rail.has(t))).toEqual([]);
  });
});

describe("the draft", () => {
  const area = (columns: number) => ({ column: 1, row: 1, columns, rows: 5 });
  const live = (...types: string[]) => types.map((type) => ({ type, kind: type }));

  it("gives a widget only one box fits to that box, and own picks to their boxes", () => {
    const shares = poolShares([
      { id: "hero", hero: true, area: area(8), home: ["stats"], live: live("playlist", "stats") },
      { id: "a", hero: false, area: area(4), home: ["stats"], live: live("stats", "photo") },
      { id: "b", hero: false, area: area(4), home: [], live: live("stats", "photo") },
    ]);
    expect(shares.get("hero")).toEqual(new Set(["playlist"]));
    expect(shares.get("a")).toEqual(new Set(["stats"]));
    expect(shares.get("b")).toEqual(new Set(["photo"]));
  });

  it("is the same for the same boxes, whatever else", () => {
    const boxes = [
      { id: "x", hero: false, area: area(4), home: [], live: live("a", "b", "c") },
      { id: "y", hero: false, area: area(4), home: [], live: live("a", "b", "c") },
    ];
    expect(poolShares(boxes)).toEqual(poolShares(boxes));
    const sizes = [...poolShares(boxes).values()].map((s) => s.size).sort();
    expect(sizes).toEqual([1, 2]);
  });
});

describe("widgets a box outside the pool plays (#977)", () => {
  it("are no pool box's share, as the player shows one widget per screen", () => {
    const regions = buildRegions({
      zone: {
        key: "main",
        layoutId: "dashboard",
        regions: { online: { widgets: [{ widget: "stats" }] } },
      },
      windowLayoutId: null,
      themeLayouts: [],
      portrait: false,
      facts: liveFacts(ALL_LIVE),
    }).regions.filter((r) => !r.id.startsWith("_"));
    expect(played(regions.find((r) => r.id === "online") as RegionView)).toEqual(
      new Set(["stats"]),
    );
    for (const r of pooled(regions).filter((b) => b.id !== "online")) {
      expect(played(r), r.id).not.toContain("stats");
    }
    const rightNow = regions.find((r) => r.id === "right_now");
    if (rightNow !== undefined) expect(played(rightNow).size).toBeGreaterThan(0);
  });
});

describe("the screen shots' pool boxes (test/stack/pool-shots.mjs)", () => {
  it.each([3, 4, 8] as const)("are what compose gives with %i live widgets", async (n) => {
    const { POOL_BOXES } = await import("./stack/pool-shots.mjs");
    const composed = pooled(dashboard(ALL_LIVE.slice(0, n))).map((r) => [
      r.id,
      r.role,
      r.area,
      [...played(r)],
    ]);
    expect(POOL_BOXES[n]).toEqual(composed);
  });
});

describe("the activity graphs in the pool (#987)", () => {
  const graphs = (r: RegionView | undefined) =>
    new Set(
      (r?.order ?? [])
        .map((i) => r?.widgets[i])
        .filter((w) => w?.widget === "activity_graph")
        .map((w) => w?.view.label),
    );
  const build = (layoutId: string, facts = liveFacts(ALL_LIVE)) =>
    buildRegions({ zone: { key: "main", layoutId, regions: {} }, windowLayoutId: null, themeLayouts: [], portrait: false, facts }).regions; // prettier-ignore
  const FIVE = ["Online · 24 h", "In voice · 24 h", "Chat · 24 h", "Online · whole event", "Games · hour by day"]; // prettier-ignore

  /**
   * The graphs a box plays over `cycles` of its cycles, as a screen holding the compose at
   * `facts.now` counts them (player/src/rotation.ts): the push sends no change the clock alone
   * makes, so one state must rotate them.
   */
  const overCycles = (
    layoutId: string,
    id: string,
    turns: number,
    facts = liveFacts(ALL_LIVE),
    cycles = 10,
  ) => {
    const seen = new Set<unknown>();
    const r = build(layoutId, facts).find((x) => x.id === id) as RegionView;
    // The graphs take one widget's turns (#1257): 2 in the box whose own list names a graph.
    expect(r.order.filter((i) => r.widgets[i]?.widget === "activity_graph")).toHaveLength(turns);
    const cycleMs = r.order.reduce((s, i) => s + (r.widgets[i]?.dwell_seconds ?? 0), 0) * 1000;
    const start = Date.parse(r.cycle_started_at);
    // A later compose has the same order, so a push never swaps a graph in mid-turn.
    const later = { ...facts, now: new Date(start + 3 * cycleMs + 1000) };
    expect(build(layoutId, later).find((x) => x.id === id)?.order).toEqual(r.order);
    for (let at = start; at < start + cycles * cycleMs;) {
      const turn = shownAt(r, "main", at);
      const w = turn.index === null ? undefined : r.widgets[turn.index];
      if (w?.widget === "activity_graph") seen.add(w.view.label);
      at = turn.until;
    }
    return seen;
  };

  it("rotates several graphs in one Dashboard box, as one widget's turns, each skipped under three hours", () => {
    // No chat counted yet: its graph waits, the other four take turns.
    expect(overCycles("dashboard", "online", 2)).toEqual(
      new Set(FIVE.filter((l) => l !== "Chat · 24 h")),
    );
    const chat = liveFacts(ALL_LIVE);
    chat.presence = { ...chat.presence, online: chat.presence?.online ?? [], in_voice: chat.presence?.in_voice ?? [], messages: chat.presence?.online ?? [] }; // prettier-ignore
    expect(overCycles("dashboard", "online", 2, chat)).toEqual(new Set(FIVE));
    const short = { ...liveFacts(ALL_LIVE), activity: { hours: botHours(2), window_hours: 96 } };
    expect(overCycles("dashboard", "online", 2, short)).toEqual(new Set(["Online · 24 h", "In voice · 24 h"])); // prettier-ignore
  });

  it("rotates them in a Pulse box too", () => {
    const box = build("pulse").find((r) => graphs(r).size > 0);
    expect(overCycles("pulse", box?.id ?? "", 1).size).toBe(4);
  });
});

describe("the run of show in the draft (#1088)", () => {
  it("takes the coming hours with it as its Hours page: no other box is dealt them", () => {
    const live = (...types: string[]) => types.map((type) => ({ type, kind: "schedule" }));
    const shares = poolShares([
      { id: "rail", hero: false, area: { column: 9, row: 2, columns: 4, rows: 10 }, home: ["agenda_now"], live: live("agenda_now", "agenda_timeline") },
      { id: "online", hero: false, area: { column: 5, row: 2, columns: 4, rows: 5 }, home: [], live: live("agenda_timeline", "countdown") },
    ]); // prettier-ignore
    expect([...(shares.get("rail") ?? [])]).toEqual(["agenda_now"]);
    expect([...(shares.get("online") ?? [])]).toEqual(["countdown"]);
  });

  // The Hero layout's hero fits both and may reach the coming hours first (#1447): it takes the
  // run of show in their place, or one cycle draws the Hours line two and three times.
  it("deals a box the line fits the run of show, not the coming hours too, whichever it meets first", () => {
    for (const live of [["agenda_timeline", "agenda_now", "countdown"], ALL_LIVE] as const) {
      const hero = dashboard(live, "hero").find((r) => r.id === "hero") as RegionView;
      expect(played(hero), live.join()).toContain("agenda_now");
      expect(played(hero), live.join()).not.toContain("agenda_timeline");
    }
    const kinds = (...types: string[]) => types.map((type) => ({ type, kind: "schedule" }));
    const shares = poolShares([
      { id: "hero", hero: true, area: { column: 1, row: 2, columns: 12, rows: 10 }, home: [], live: kinds("agenda_timeline", "agenda_now") },
    ]); // prettier-ignore
    expect([...(shares.get("hero") ?? [])]).toEqual(["agenda_now"]);
    // A box whose own list names the coming hours still draws them.
    const listed = poolShares([
      { id: "hero", hero: true, area: { column: 1, row: 2, columns: 12, rows: 10 }, home: ["agenda_timeline"], live: kinds("agenda_timeline", "agenda_now") },
    ]); // prettier-ignore
    expect(listed.get("hero")?.has("agenda_timeline")).toBe(true);
  });

  // A theme layout may list the run of show after another own pick of a box (#1480): the hero
  // that meets the coming hours first must not take it in their place, or that box loses it,
  // nor keep the hours, which that box then draws as its Hours page.
  it("leaves the run of show to the box whose layout picks it, and the hours to that box", () => {
    const kinds = (...types: string[]) => types.map((type) => ({ type, kind: "schedule" }));
    const shares = poolShares(
      [
        { id: "hero", hero: true, area: { column: 1, row: 1, columns: 8, rows: 10 }, home: ["slideshow"], live: kinds("slideshow", "agenda_timeline", "agenda_now", "countdown") },
        { id: "b", hero: false, area: { column: 9, row: 1, columns: 4, rows: 6 }, home: ["countdown", "agenda_now"], live: kinds("countdown", "agenda_now", "agenda_timeline") },
      ],
      { columns: 12, rows: 12 },
    ); // prettier-ignore
    expect([...(shares.get("b") ?? [])].sort()).toEqual(["agenda_now", "countdown"]);
    // The hero met the hours before b took the run of show: it gives them back, or the Hours
    // line shows in two boxes.
    expect([...(shares.get("hero") ?? [])].sort()).toEqual(["slideshow"]);
  });
});
