/**
 * What a zone draws, counted once (#1420, the root of #1300): every widget type that can appear
 * in a zone (its boxes, its claims and their steps, a full screen's aside, the takeover arc's
 * stages) is in `drawnTypes`, from which the reads, the rebuild plan and the version are taken.
 * The walk builds every built-in layout in both orientations under each claim Moments makes and
 * each of the tournament's timed phases, and fails on a widget the count leaves out.
 */
import { describe, expect, it } from "vitest";
import { DEFAULT_HOLDS } from "../src/compose/arc.js";
import { overrideOf } from "../src/compose/claims.js";
import type { Override } from "../src/compose/claims.js";
import { sourceTypes } from "../src/compose/content.js";
import { drawnTypes } from "../src/compose/drawn.js";
import type { FoodOrder } from "../src/compose/food.js";
import { foodClaim } from "../src/compose/food-view.js";
import { BUILT_IN_LAYOUTS } from "../src/compose/layouts.js";
import { withMilestone } from "../src/compose/milestone-full.js";
import { withTourney } from "../src/compose/tourney.js";
import type { TourneyFeed } from "../src/compose/tourney.js";
import type { AgendaItem, ZoneFacts } from "../src/compose/widgets.js";
import { placeZone } from "../src/compose/zone-claims.js";
import type { ZoneView } from "../src/compose/zone-claims.js";
import { FEEDS, T0, feed, iso } from "./timed-turns.js";

/** The arc's stages over a 30-minute window from T0 (opening 90 s, final 5 min by default). */
const STAGES = { opening: T0 + 30_000, box: T0 + 600_000, final: T0 + 1_650_000 };
const MID = STAGES.box;

const item = (id: string, from: number, to: number): AgendaItem => ({
  id,
  title: `Item ${id}`,
  kind: "talk",
  starts_at: iso(from),
  ends_at: iso(to),
  delay_minutes: 0,
  location: null,
  visibility: "public",
});

const order = (seq: number, state: string, extra: Partial<FoodOrder> = {}): FoodOrder => ({
  id: `o_${String(seq)}`,
  seq,
  state,
  pizzeria_name: "Demo Pizzeria",
  target_at: null,
  closes_at: iso(1800),
  estimate_at: null,
  pickup: "the café",
  holder_name: "Demo Player",
  pizza_count: 4,
  people_count: 3,
  placed_at: null,
  arrived_at: null,
  ...extra,
});

/**
 * Every source a box or a claim may draw from, all with something to show; a reached milestone
 * only when asked, since its full screen would hide the claims under its rank. The coming hours'
 * line is left out: it costs half a build, and a box without it is still counted (entriesOf).
 */
function factsAt(nowMs: number, tourney: TourneyFeed | null, milestone = false): ZoneFacts {
  const items = [item("i_1", -600, 1200), item("i_2", 1200, 3600), item("i_3", 3600, 7200)];
  const reached = { kind: "online", value: 200, reached_at: new Date(nowMs - 10_000).toISOString(), until: new Date(nowMs + 290_000).toISOString() }; // prettier-ignore
  return {
    now: new Date(nowMs),
    timeZone: "UTC",
    origin: "https://demo.example",
    eventName: "Demo Event",
    logoUrl: null,
    agenda: { current: items.slice(0, 1), next: items.slice(1, 2), later: items.slice(2) },
    venue: null,
    ticker: { text: "A line", until: null, source: null },
    zoneKey: "main",
    food: { orders: [order(7, "open")], names: true },
    playing: { games: [{ game_id: "g_1", name: "Demo Game", players: 4 }] },
    stats: { online: 40 },
    milestone: milestone ? reached : null,
    tourney,
    holds: DEFAULT_HOLDS,
  };
}

function ov(template: string, regions: string[], extra: Record<string, unknown> = {}): Override {
  const { content = {}, module = "moments", ...rest } = extra;
  const o = overrideOf({
    id: `ov_${template}_${regions.join("_")}`,
    kind: regions[0] === "full" ? "takeover" : regions[0] === "overlay" ? "overlay" : "block",
    zones: [],
    rank: 80,
    source: { module, event_id: null, ref: "r_1" },
    template,
    content: { title: "A moment", ...(content as object) },
    regions,
    starts_at: iso(0),
    ends_at: null,
    ...rest,
  });
  if (o === null) throw new Error(`${template} does not parse`);
  return o;
}

/**
 * Every claim template Moments can make: the templates of its overrides plus its
 * `STEP_TEMPLATES` (modules/moments/src/story/form.ts; a round's claim takes its first
 * step's template), one claim each in every kind of place.
 */
const TEMPLATES = ["announcement", "title_card", "hot_game", "leaderboard", "winner_card", "video", "sting", "pizza_placed", "match_called", "ticker", "countdown", "stream", "photo", "message", "qr", "bracket", "agenda_now"]; // prettier-ignore
const CHAINS = [["full"], ["hero", "rail", "ticker"], ["overlay"]];

/** As MARKS_ZONE (timed-turns.ts): its one box draws a clock alone, no pool. */
const CLOCK_ZONE = { key: "main", layout_id: "hero", regions: { header: { hidden: true }, rail: { hidden: true }, hero: { widgets: [{ widget: "clock" }] } } }; // prettier-ignore

type Regions = Record<string, Record<string, unknown>>;
interface Place {
  id: string;
  portrait: boolean;
  regions?: Regions;
}

/** Each built-in layout in both orientations, with its own boxes. */
const EVERY: Place[] = BUILT_IN_LAYOUTS.flatMap((l) => [false, true].map((p) => ({ id: l.id, portrait: p }))); // prettier-ignore
/**
 * The clock zone, where a claim's widget can only be counted from the claim (a pool box counts
 * every pool type, and would hide a miss), beside layouts with their own boxes.
 */
const CLOCK: Place = { id: "hero", portrait: false, regions: CLOCK_ZONE.regions };
/**
 * A layout whose hero is its main box (the tournament's story there, Playing now on the rail) in
 * both orientations, and one whose hero is not.
 */
const MAIN_AND_NOT: Place[] = [CLOCK, { id: "pulse", portrait: false }, { id: "pulse", portrait: true }, { id: "dashboard", portrait: false }]; // prettier-ignore
const LANDSCAPE = MAIN_AND_NOT.filter((l) => !l.portrait);

interface Case {
  at: number;
  tourney?: TourneyFeed;
  claims: Override[];
  milestone?: boolean;
  layouts: Place[];
}

const lastCall = (regions: string[]) =>
  ov("pizza_placed", regions, { content: { seq: 7, pizzeria_name: "Demo Pizzeria", stage: "last_call", closes_at: iso(1800) } }); // prettier-ignore
const card = (level: string, module: string, regions = ["full"]) =>
  ov("announcement", regions, { module, content: { level, body: "" } });
const steps = [{ template: "photo", content: {}, duration_ms: 5000 }, { template: "pizza_placed", content: {}, duration_ms: 5000 }]; // prettier-ignore
const PHASES = { ...FEEDS, live: feed("live", { since: iso(0), until: iso(1800) }) };

/** A case under its name, for Object.fromEntries. */
const named = (name: string, c: Case): [string, Case] => [name, c];

const CASES: Record<string, Case> = {
  "no claim": { at: MID, claims: [], layouts: [CLOCK, ...EVERY] },
  "a reached milestone": { at: MID, claims: [], milestone: true, layouts: [CLOCK, ...EVERY] },
  "a claim with steps": { at: MID, claims: [ov("title_card", ["full"], { steps })], layouts: [CLOCK, ...EVERY] }, // prettier-ignore
  ...Object.fromEntries(TEMPLATES.flatMap((t) => CHAINS.map((c) => named(`${t} in ${c.join(",")}`, { at: MID, claims: [ov(t, c)], layouts: LANDSCAPE })))), // prettier-ignore
  ...Object.fromEntries(["info", "important", "urgent"].flatMap((level) => ["pizza", "moments"].map((m) => named(`an ${level} ${m} announcement`, { at: MID, claims: [card(level, m)], layouts: MAIN_AND_NOT })))), // prettier-ignore
  ...Object.fromEntries(
    Object.entries(STAGES).flatMap(([stage, at]) => [
      named(`the food last call, ${stage}`, { at, claims: [lastCall(["hero", "rail"])], layouts: [CLOCK, ...EVERY] }), // prettier-ignore
      ...Object.entries(PHASES).map(([kind, f]) => named(`the tournament's ${kind}, ${stage}`, { at, tourney: f, claims: [], layouts: MAIN_AND_NOT })), // prettier-ignore
    ]),
  ),
  ...Object.fromEntries(Object.entries(PHASES).map(([kind, f]) => named(`the tournament's ${kind} beside a card`, { at: STAGES.box, tourney: f, claims: [card("info", "pizza", ["hero", "rail"])], layouts: MAIN_AND_NOT }))), // prettier-ignore
};

/** The type a claimed region draws (contracts/screen.md, What a claimed region shows). */
const asWidget = (template: string) => (template === "pizza_placed" ? "food_status" : template);

/**
 * Every widget type that appears in a built zone: each box's, each claim's and its steps', and
 * any nested `widget` (an aside, or a field a later change adds).
 */
function appearing(view: ZoneView): Set<string> {
  const out = new Set<string>();
  const walk = (v: unknown): void => {
    if (Array.isArray(v)) for (const x of v) walk(x);
    else if (typeof v === "object" && v !== null) {
      for (const [k, x] of Object.entries(v)) {
        if (k === "widget" && typeof x === "string") out.add(x);
        else walk(x);
      }
    }
  };
  for (const r of view.regions) {
    walk(r.widgets);
    if (r.claim === null) continue;
    out.add(asWidget(r.claim.template));
    for (const s of r.claim.steps ?? []) out.add(asWidget(s.template));
    walk(r.claim);
  }
  return out;
}

/** A zone built as compose builds it (state.ts), and the types that appear in it uncounted. */
function missed(c: Case, { id: layoutId, portrait, regions = {} }: Place): string[] {
  const facts = factsAt(c.at, c.tourney ?? null, c.milestone);
  const zone = { key: "main", layout_id: layoutId, regions };
  const claims = withMilestone(withTourney(c.claims.map((o) => foodClaim(o, facts)), facts), facts); // prettier-ignore
  const input = { zone: { key: "main", layoutId, regions }, windowLayoutId: null, themeLayouts: [], portrait, facts }; // prettier-ignore
  const view = placeZone(input, claims, true);
  const counted = drawnTypes([view], zone, claims);
  return [...appearing(view)].filter((t) => !counted.has(t));
}

describe("every widget that can appear in a zone is counted", () => {
  it.each(Object.keys(CASES))("%s", (name) => {
    const c = CASES[name];
    if (c === undefined) throw new Error(name);
    const misses = c.layouts.flatMap((l) => missed(c, l).map((t) => `${l === CLOCK ? "clock zone" : l.id}${l.portrait ? " portrait" : ""}: ${t}`)); // prettier-ignore
    expect(misses).toEqual([]);
  });
});

/** What the clock zone draws under these claims, counted as compose counts it. */
function drawnIn(claims: Override[]): Set<string> {
  const facts = factsAt(MID, null);
  const view = placeZone({ zone: { key: "main", layoutId: "hero", regions: CLOCK_ZONE.regions }, windowLayoutId: null, themeLayouts: [], portrait: false, facts }, claims, true); // prettier-ignore
  return drawnTypes([view], CLOCK_ZONE, claims);
}

describe("what the count holds", () => {
  it("the clock alone for a zone that draws it and no claim", () => {
    expect([...drawnIn([])]).toEqual(["clock"]);
  });

  it("a pizza-sourced announcement's food box beside it, wherever it lands now (#1412)", () => {
    expect(drawnIn([card("important", "pizza", ["hero"])]).has("food_status")).toBe(true);
  });

  it("now and next beside a full-screen card, so the run of show's hours turn on time", () => {
    expect(drawnIn([card("info", "moments")]).has("agenda_now")).toBe(true);
  });

  it("the food box beside an announcement of Food's only (#1412)", () => {
    expect(drawnIn([card("important", "moments")]).has("food_status")).toBe(false);
  });

  it("no aside beside an urgent card nor beside another template", () => {
    const drawn = drawnIn([card("urgent", "pizza"), ov("countdown", ["full"])]);
    expect(drawn.has("food_status")).toBe(false);
    expect(drawn.has("agenda_now")).toBe(false);
  });

  it("a step's template, which replaces the claim's while it runs", () => {
    const claims = [ov("title_card", ["full"], { steps: [{ template: "pizza_placed", content: {}, duration_ms: 5000 }] })]; // prettier-ignore
    expect(drawnIn(claims).has("food_status")).toBe(true);
  });
});

describe("the reads take the count", () => {
  it("the surges for a Moments hot game in a zone whose boxes draw neither it nor Playing now (#1412)", () => {
    expect(sourceTypes(drawnIn([ov("hot_game", ["rail"])]), true).has("hot_game")).toBe(true);
    expect(sourceTypes(drawnIn([]), true).has("hot_game")).toBe(false);
  });

  it("only the hub's own sources for the hub's view", () => {
    const hub = sourceTypes(new Set(["hot_game", "photo", "stats"]), false);
    expect([...hub].sort()).toEqual(["hot_game", "stats"]);
    expect(sourceTypes(new Set(["hot_game", "photo"]), true)).toEqual(new Set(["hot_game", "photo"])); // prettier-ignore
  });
});
