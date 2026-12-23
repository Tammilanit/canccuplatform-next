/**
 * News for the pool (contracts/screen.md, The pool, News; #923 D10): a notable change marks
 * `news_at` once per event, a first sight is no news, and a mark stays news for 90 s.
 */
import { platformKey } from "@lanstage/kit";
import { describe, expect, it } from "vitest";
import type { Kv } from "../src/kv.js";
import { markNews, milestoneOf, notableKey } from "../src/compose/news.js";

function memoryKv(m = new Map<string, string>()): Kv {
  return {
    get: (k: string) => Promise.resolve(m.get(k) ?? null),
    set: (k: string, v: string) => {
      m.set(k, v);
      return Promise.resolve();
    },
  } as unknown as Kv;
}

const board = (rows: [number, string, number][]) => ({
  widget: "leaderboard",
  view: {
    empty: false,
    rows: rows.map(([rank, name, points]) => ({ rank, name, points })),
  } as Record<string, unknown>,
});
const zone = (...widgets: ReturnType<typeof board>[]) => ({ regions: [{ widgets }] });
const at = (s: number) => new Date(Date.UTC(2026, 2, 14, 18, 0, s));

describe("news", () => {
  it("is no news at first sight, news when the standings move, and kept as it was after", async () => {
    const kv = memoryKv();
    const first = zone(board([[1, "Team Aurora", 42]]));
    await markNews(kv, "t1", [first], at(0));
    expect(first.regions[0]?.widgets[0]).not.toHaveProperty("news_at");
    const moved = zone(board([[1, "Team Borealis", 44]]));
    await markNews(kv, "t1", [moved], at(10));
    expect(moved.regions[0]?.widgets[0]).toHaveProperty("news_at", at(10).toISOString());
    const again = zone(board([[1, "Team Borealis", 44]]));
    await markNews(kv, "t1", [again], at(30));
    expect(again.regions[0]?.widgets[0]).toHaveProperty("news_at", at(10).toISOString());
  });

  it("takes a correction's standings quietly: no news, and the next real change is (#1495, E7)", async () => {
    const kv = memoryKv();
    await markNews(kv, "t1", [zone(board([[1, "Team Aurora", 42]]))], at(0));
    const fixed = board([[1, "Team Aurora", 40]]);
    fixed.view.corrected = true;
    const corrected = zone(fixed);
    await markNews(kv, "t1", [corrected], at(10));
    expect(corrected.regions[0]?.widgets[0]).not.toHaveProperty("news_at");
    const after = zone(board([[1, "Team Aurora", 40]]));
    await markNews(kv, "t1", [after], at(80));
    expect(after.regions[0]?.widgets[0]).not.toHaveProperty("news_at");
    const moved = zone(board([[1, "Team Borealis", 44]]));
    await markNews(kv, "t1", [moved], at(90));
    expect(moved.regions[0]?.widgets[0]).toHaveProperty("news_at", at(90).toISOString());
  });

  it("gives two zones of one event one mark, and stops being news after 90 s", async () => {
    const kv = memoryKv();
    await markNews(kv, "t1", [zone(board([[1, "Team Aurora", 42]]))], at(0));
    await markNews(kv, "t1", [zone(board([[1, "Team Aurora", 45]]))], at(5));
    const other = zone(board([[1, "Team Aurora", 45]]));
    await markNews(kv, "t1", [other], at(20));
    expect(other.regions[0]?.widgets[0]).toHaveProperty("news_at", at(5).toISOString());
    const late = zone(board([[1, "Team Aurora", 45]]));
    await markNews(kv, "t1", [late], new Date(at(5).getTime() + 90_000));
    expect(late.regions[0]?.widgets[0]).not.toHaveProperty("news_at");
  });

  it("stays news for the event's news_seconds when set (#1486)", async () => {
    const kv = memoryKv();
    await markNews(kv, "t1", [zone(board([[1, "Team Aurora", 42]]))], at(0));
    await markNews(kv, "t1", [zone(board([[1, "Team Aurora", 45]]))], at(5));
    const late = zone(board([[1, "Team Aurora", 45]]));
    await markNews(kv, "t1", [late], new Date(at(5).getTime() + 90_000), true, undefined, 120_000);
    expect(late.regions[0]?.widgets[0]).toHaveProperty("news_at", at(5).toISOString());
    const short = zone(board([[1, "Team Aurora", 45]]));
    await markNews(kv, "t1", [short], new Date(at(5).getTime() + 30_000), true, undefined, 30_000);
    expect(short.regions[0]?.widgets[0]).not.toHaveProperty("news_at");
  });

  it("cheers milestones online only going up", () => {
    expect(milestoneOf(49)).toBe(0);
    expect(milestoneOf(100)).toBe(100);
    expect(milestoneOf(520)).toBe(500);
    expect(milestoneOf(760)).toBe(750);
    expect(notableKey("stats", { empty: false, online: 99 })).toBe("50");
    expect(notableKey("photo", { empty: false })).toBeNull();
    expect(notableKey("leaderboard", { empty: true })).toBeNull();
  });

  it("marks no news for a milestone going down", async () => {
    const kv = memoryKv();
    const stats = (online: number) => ({
      regions: [
        {
          widgets: [{ widget: "stats", view: { empty: false, online } as Record<string, unknown> }],
        },
      ],
    });
    await markNews(kv, "t1", [stats(120)], at(0));
    const down = stats(98);
    await markNews(kv, "t1", [down], at(10));
    expect(down.regions[0]?.widgets[0]).not.toHaveProperty("news_at");
    const up = stats(151);
    await markNews(kv, "t1", [up], at(20));
    expect(up.regions[0]?.widgets[0]).toHaveProperty("news_at", at(20).toISOString());
  });

  const stats = (online: number) => ({
    regions: [
      { widgets: [{ widget: "stats", view: { empty: false, online } as Record<string, unknown> }] },
    ],
  });

  it("keeps the standings of two tournaments apart, so zones showing each make no news", async () => {
    const kv = memoryKv();
    const of = (tournament: string, name: string) => {
      const b = board([[1, name, 10]]);
      b.view.tournament_id = tournament;
      return zone(b);
    };
    for (const s of [0, 10, 20]) {
      const kids = of("tn_kids", "Kid A");
      const demo = of("tn_demo", "Team Aurora");
      await markNews(kv, "t1", [kids], at(s));
      await markNews(kv, "t1", [demo], at(s + 1));
      expect(kids.regions[0]?.widgets[0]).not.toHaveProperty("news_at");
      expect(demo.regions[0]?.widgets[0]).not.toHaveProperty("news_at");
    }
    const moved = of("tn_kids", "Kid B");
    await markNews(kv, "t1", [moved], at(40));
    expect(moved.regions[0]?.widgets[0]).toHaveProperty("news_at", at(40).toISOString());
    const other = of("tn_demo", "Team Aurora");
    await markNews(kv, "t1", [other], at(41));
    expect(other.regions[0]?.widgets[0]).not.toHaveProperty("news_at");
  });

  it("writes nothing when a milestone dips and the mark stays as it was", async () => {
    let writes = 0;
    const kv = memoryKv();
    const set = kv.set.bind(kv);
    kv.set = (...a: Parameters<Kv["set"]>) => {
      writes += 1;
      return set(...a);
    };
    await markNews(kv, "t1", [stats(120)], at(0));
    expect(writes).toBe(1);
    await markNews(kv, "t1", [stats(98)], at(10));
    expect(writes).toBe(1);
  });

  it("is no news again when online dips below a mark and comes back", async () => {
    const kv = memoryKv();
    await markNews(kv, "t1", [stats(101)], at(0));
    await markNews(kv, "t1", [stats(120)], at(1));
    await markNews(kv, "t1", [stats(60)], at(100));
    const back = stats(120);
    await markNews(kv, "t1", [back], at(200));
    expect(back.regions[0]?.widgets[0]).not.toHaveProperty("news_at");
    const dipped = stats(101);
    await markNews(kv, "t1", [dipped], at(300));
    await markNews(kv, "t1", [stats(99)], at(310));
    const again = stats(101);
    await markNews(kv, "t1", [again], at(320));
    expect(again.regions[0]?.widgets[0]).not.toHaveProperty("news_at");
  });

  it("only reads the marks for a preview", async () => {
    const kv = memoryKv();
    await markNews(kv, "t1", [stats(60)], at(0));
    await markNews(kv, "t1", [stats(160)], at(10), false);
    const live = stats(60);
    await markNews(kv, "t1", [live], at(20));
    expect(live.regions[0]?.widgets[0]).not.toHaveProperty("news_at");
  });

  // #1192: a bad value stopped every compose of the event until it expired, 6 h on.
  describe.each([
    ["not JSON", "not json"],
    ["JSON null", "null"],
    ["an array", "[1]"],
  ])("with %s stored as the marks", (_, bad) => {
    it("reads no marks, warns once, and the next write stores well-formed marks", async () => {
      const store = new Map([[platformKey("screen", "news", "t1"), bad]]);
      const kv = memoryKv(store);
      const warned: object[] = [];
      const log = { warn: (obj: object) => warned.push(obj) };
      const first = zone(board([[1, "Team Aurora", 42]]));
      await markNews(kv, "t1", [first], at(0), false, log);
      expect(first.regions[0]?.widgets[0]).not.toHaveProperty("news_at");
      await markNews(kv, "t1", [zone(board([[1, "Team Aurora", 42]]))], at(5), false, log);
      expect(warned).toHaveLength(1);
      await markNews(kv, "t1", [zone(board([[1, "Team Aurora", 42]]))], at(10), true, log);
      const stored = JSON.parse(store.get(platformKey("screen", "news", "t1")) ?? "") as unknown;
      expect(stored).toEqual({ leaderboard: { key: expect.any(String) as string, at: null } });
      const moved = zone(board([[1, "Team Borealis", 44]]));
      await markNews(kv, "t1", [moved], at(20), true, log);
      expect(moved.regions[0]?.widgets[0]).toHaveProperty("news_at", at(20).toISOString());
    });
  });

  it("drops the entries that are not a mark and keeps the others", async () => {
    const good = { key: JSON.stringify([[1, "Team Aurora", 42]]), at: null };
    const store = new Map([
      [platformKey("screen", "news", "t1"), JSON.stringify({ leaderboard: good, stats: 5, food_status: { key: 1, at: "x" } })], // prettier-ignore
    ]);
    const kv = memoryKv(store);
    const moved = zone(board([[1, "Team Borealis", 44]]));
    await markNews(kv, "t1", [moved, { regions: [{ widgets: [{ widget: "stats", view: { online: 120 } }] }] }], at(10)); // prettier-ignore
    expect(moved.regions[0]?.widgets[0]).toHaveProperty("news_at", at(10).toISOString());
    const stored = JSON.parse(store.get(platformKey("screen", "news", "t1")) ?? "") as Record<string, unknown>; // prettier-ignore
    expect(Object.keys(stored).sort()).toEqual(["leaderboard", "stats"]);
    expect(stored.stats).toEqual({ key: "100", at: null });
  });
});
