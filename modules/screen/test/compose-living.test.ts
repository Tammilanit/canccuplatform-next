/**
 * The rule that picks a living zone's shape (#1496, plan D1 with the lead's decisions): the first
 * line that holds wins; margins of one widget keep it from flipping; a type empty for under a
 * minute still counts.
 */
import { describe, expect, it } from "vitest";
import { SHAPES } from "../src/compose/layouts-living.js";
import { isLate, liveCount, wantedShape } from "../src/compose/living.js";
import type { LivingInput } from "../src/compose/living.js";

const base: LivingInput = {
  live: 4,
  phase: "build_up",
  sceneQuiet: false,
  hype: null,
  item: null,
  ceremony: false,
  tournament: false,
  slideshow: false,
  highlightWithin2h: false,
  late: false,
  current: null,
};
const want = (o: Partial<LivingInput>) => wantedShape({ ...base, ...o });

describe("the rule's lines, each with the plan's example", () => {
  it("1: quiet hours, wind-down or a quiet scene is Quiet, at any hour", () => {
    expect(want({ phase: "quiet_hours", live: 7 })).toEqual({ shape: "quiet", why: "quiet_hours", item: null }); // prettier-ignore
    expect(want({ phase: "wind_down", hype: "live" }).shape).toBe("quiet");
    expect(want({ sceneQuiet: true }).shape).toBe("quiet");
  });

  it("2: a live hype or a ceremony stands out in One big", () => {
    expect(want({ hype: "live", item: "Demo Game Cup final", live: 7 })).toEqual({ shape: "big", why: "stands_out", item: "Demo Game Cup final" }); // prettier-ignore
    expect(want({ ceremony: true, item: "Prize giving", live: 7 }).shape).toBe("big");
  });

  it("3: late (01:00–06:00) and calm is Quiet; 23:40 with 7 live is not", () => {
    expect(want({ late: true, live: 7 })).toEqual({ shape: "quiet", why: "late", item: null });
    expect(want({ late: true, hype: "quiet", live: 7 }).shape).toBe("quiet");
    expect(want({ late: false, live: 7 }).shape).toBe("six");
    expect(want({ late: true, hype: "building", live: 7 }).shape).toBe("busy");
  });

  it("4: six or more live with nothing leading is Six boxes", () => {
    expect(want({ live: 7 })).toEqual({ shape: "six", why: "nothing_leads", item: null });
    expect(want({ live: 7, hype: "building" }).shape).toBe("busy");
    expect(want({ live: 7, hype: "after" }).shape).toBe("busy");
    expect(want({ live: 7, highlightWithin2h: true }).shape).toBe("busy");
  });

  it("5: five or more live is Busy, with the item that leads", () => {
    expect(want({ live: 6, hype: "building", item: "Semis" })).toEqual({ shape: "busy", why: "one_leads", item: "Semis" }); // prettier-ignore
    expect(want({ live: 5 }).shape).toBe("busy");
  });

  it("6 and 7: two or fewer live is Quiet, three or four One big", () => {
    expect(want({ live: 2 })).toEqual({ shape: "quiet", why: "little_live", item: null });
    expect(want({ live: 3 })).toEqual({ shape: "big", why: "everyday", item: null });
    expect(want({ live: 4 }).shape).toBe("big");
  });
});

describe("the lead's decisions", () => {
  it("1: a running tournament leads but never holds One big: Busy at 5+, else One big, never Six", () => {
    expect(want({ tournament: true, live: 7, item: "Demo Cup" })).toEqual({ shape: "busy", why: "one_leads", item: "Demo Cup" }); // prettier-ignore
    expect(want({ tournament: true, live: 6 }).shape).toBe("busy");
    expect(want({ tournament: true, live: 4, item: "Demo Cup" })).toEqual({ shape: "big", why: "stands_out", item: "Demo Cup" }); // prettier-ignore
    // A match is live: the hype says so.
    expect(want({ tournament: true, live: 7, hype: "live" }).shape).toBe("big");
  });

  it("3: a live slideshow is never Six boxes nor Busy (a slide is not whole in Busy's hero)", () => {
    for (const live of [2, 3, 5, 6, 7]) {
      const shape = want({ slideshow: true, live }).shape;
      expect(shape === "six" || shape === "busy").toBe(false);
    }
    expect(want({ slideshow: true, live: 7 })).toMatchObject({ shape: "big", why: "stands_out" });
  });
});

describe("the margins", () => {
  it("keeps Six boxes at 5 and leaves at 4", () => {
    expect(want({ live: 5, current: "six" }).shape).toBe("six");
    expect(want({ live: 4, current: "six" }).shape).toBe("busy");
    expect(want({ live: 5, current: "busy" }).shape).toBe("busy");
  });

  it("keeps Busy at 4 and leaves at 3", () => {
    expect(want({ live: 4, current: "busy" }).shape).toBe("busy");
    expect(want({ live: 3, current: "busy" }).shape).toBe("big");
    expect(want({ live: 4, current: "big" }).shape).toBe("big");
  });

  it("resolves each shape to its layout on both orientations", () => {
    expect(SHAPES[want({ phase: "quiet_hours" }).shape]).toEqual({ landscape: "quiet", portrait: "quiet_portrait" }); // prettier-ignore
  });
});

describe("the live count", () => {
  const NOW = 1_000_000;
  it("counts the pool's types with something to show, the graphs as one, the hours with the run of show", () => {
    const n = liveCount(
      [
        { type: "activity_graph", empty: false },
        { type: "activity_graph", empty: false },
        { type: "agenda_now", empty: false },
        { type: "agenda_timeline", empty: false },
        { type: "voice_rooms", empty: true },
        { type: "top_games", empty: false },
      ],
      [],
      new Map(),
      NOW,
    );
    expect(n).toBe(3);
  });

  it("leaves out the excluded, and counts a type empty for under a minute", () => {
    const types = [
      { type: "top_games", empty: false },
      { type: "voice_rooms", empty: true },
      { type: "stats", empty: true },
    ];
    const seen = new Map([
      ["voice_rooms", NOW - 59_000],
      ["stats", NOW - 61_000],
    ]);
    expect(liveCount(types, ["top_games"], seen, NOW)).toBe(1);
  });
});

describe("late", () => {
  it("is 01:00 to 06:00 in the event's time", () => {
    expect(isLate(Date.parse("2026-03-14T23:40:00Z"), "UTC")).toBe(false);
    expect(isLate(Date.parse("2026-03-15T01:00:00Z"), "UTC")).toBe(true);
    expect(isLate(Date.parse("2026-03-15T05:59:00Z"), "UTC")).toBe(true);
    expect(isLate(Date.parse("2026-03-15T06:00:00Z"), "UTC")).toBe(false);
    expect(isLate(Date.parse("2026-03-14T23:30:00Z"), "Europe/Helsinki")).toBe(true);
  });
});
