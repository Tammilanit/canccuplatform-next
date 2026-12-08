/**
 * The evening's stories in the rotation by the hype curve (#950; step 7 plan, The show's phases
 * and the hype curve, L12): a small box long before and long after its session, more turns as it
 * nears, the hero while it is live and for the result.
 */
import { describe, expect, it } from "vitest";
import { buildRegions } from "../src/compose/build.js";
import type { BuildInput, RegionView } from "../src/compose/build.js";
import { BUILT_IN_LAYOUTS } from "../src/compose/layouts.js";
import type { Layout } from "../src/compose/layouts.js";
import { POOL, boxPixels, fits } from "../src/compose/pool.js";
import { weightOf } from "../src/compose/pool-weights.js";
import type { WeightInputs } from "../src/compose/pool-weights.js";
import { SHOW_TYPES } from "../src/compose/show.js";
import type { ZoneFacts } from "../src/compose/widgets.js";

const NOW = new Date("2026-11-21T21:30:00Z");
const layout = (id: string): Layout => BUILT_IN_LAYOUTS.find((l) => l.id === id) as Layout;
const fitting = (layoutId: string, id: string): string[] => {
  const l = layout(layoutId);
  const box = boxPixels(l.regions.find((r) => r.id === id)?.area as never, l);
  return POOL.filter((p) => fits(p, box)).map((p) => p.widget);
};

const inputs = (over: Partial<WeightInputs> = {}): WeightInputs => ({
  now: NOW,
  hypePhase: null,
  phase: "peak",
  nextStarts: [],
  closes: [],
  home: [],
  exclude: [],
  ...over,
});
const weigh = (widget: string, over: Partial<WeightInputs>) => weightOf(widget, widget, inputs(over)); // prettier-ignore

describe("the stories in the pool", () => {
  it("play as the tournament's, in a rail and larger, never in a one-line strip", () => {
    for (const type of SHOW_TYPES)
      expect(POOL.find((p) => p.widget === type)).toMatchObject({ kind: "tournament" });
    expect(fitting("pulse", "rail")).toEqual(expect.arrayContaining([...SHOW_TYPES]));
    expect(fitting("dashboard", "online")).toEqual(expect.arrayContaining([...SHOW_TYPES]));
    expect(fitting("pulse_portrait", "rail")).toEqual(
      expect.arrayContaining(["stat_highlight", "rivalry", "climber"]),
    );
    for (const type of SHOW_TYPES) expect(fitting("pulse_portrait", "right_now")).not.toContain(type); // prettier-ignore
  });

  it("follow the hype curve: out of the hero long before and after, the hero once live", () => {
    for (const hypePhase of [null, "quiet", "building"]) {
      expect(weigh("player_spotlight", { hypePhase, hero: true })).toBe(0);
      expect(weigh("player_spotlight", { hypePhase })).toBeGreaterThan(0);
    }
    expect(weigh("rivalry", { hypePhase: "quiet" })).toBe(1);
    expect(weigh("rivalry", { hypePhase: "building" })).toBe(2);
    expect(weigh("rivalry", { hypePhase: "live", hero: true })).toBe(3);
    // After the result: the stories come back often, the recap the most.
    expect(weigh("climber", { hypePhase: "after", hero: true })).toBe(2);
    expect(weigh("session_recap", { hypePhase: "after", hero: true })).toBe(3);
    // The other widgets keep their weights, in the hero too.
    expect(weigh("leaderboard", { hypePhase: "after", hero: true })).toBe(1);
    expect(weigh("photo", { hypePhase: "quiet", hero: true })).toBe(1);
  });
});

const CARD = { name: "Kestrel", initial: "K", headline: "3 podiums in a row", badges: [], points: 14 }; // prettier-ignore

const facts = (): ZoneFacts => ({
  now: NOW,
  timeZone: "UTC",
  origin: "https://demo.example",
  eventName: "Demo Event",
  logoUrl: null,
  agenda: { current: [], next: [] },
  venue: null,
  ticker: { text: null, until: null, source: null },
  stats: { members: 300, online: 120, in_voice: 30 },
  tourney: {
    phase: null,
    bracket: null,
    leaderboard: null,
    progress: null,
    finalists: null,
    spotlights: { title: "Spotlight", cards: [CARD] },
    changes_at: null,
  },
});

function played(hypePhase: string | null): Record<string, (string | undefined)[]> {
  const input: BuildInput = {
    zone: { key: "main", layoutId: "dashboard", regions: {}, hubQr: "rotate" },
    windowLayoutId: null,
    themeLayouts: [],
    portrait: false,
    facts: facts(),
    hypePhase,
  };
  const regions = buildRegions(input).regions.filter((r: RegionView) => !r.id.startsWith("_"));
  return Object.fromEntries(regions.map((r) => [r.id, r.order.map((i) => r.widgets[i]?.widget)]));
}

describe("a spotlight on a Dashboard", () => {
  it("plays in a small box while it is quiet, and may take the hero once the session is live", () => {
    const quiet = played("quiet");
    expect(quiet.hero).not.toContain("player_spotlight");
    expect(Object.values(quiet).flat()).toContain("player_spotlight");
    expect(Object.values(played("live")).flat()).toContain("player_spotlight");
  });
});
