/**
 * The composed state's regions (contracts/screen.md, The Pulse options and Composed state): a
 * pure function of the zone, the layout and what the sources said, so every screen of a zone
 * gets the same answer and the rules are tested without a stack.
 */
import { boxSettingsFor, playsBy } from "./box-settings.js";
import { boxWidgets, placedBoxes } from "./boxes.js";
import { jumpAt } from "./director.js";
import { chooseLayout, roleOf, unitsWide } from "./layouts.js";
import type { Area, Layout, LayoutRegion, WidgetEntry } from "./layouts.js";
import { partsOf } from "./parts.js";
import { poolPlan } from "./pool-box.js";
import type { PoolPlan } from "./pool-box.js";
import { poolShares } from "./pool-share.js";
import { shuffled } from "./seeded.js";
import type { HeaderMode, HubQrMode } from "./parts.js";
import { grown, traded } from "./showcase.js";
import { foldedLine, handedOver, isUpright, isWaiting, takesColumn } from "./waiting.js";
import { viewOf } from "./widgets.js";
import type { ZoneFacts } from "./widgets.js";

import { NOT_HERO, idleOf, region, withGraphs } from "./region.js";
import type { RegionView, WidgetView } from "./region.js";

export { CHIPS, DEFAULT_DWELL_S, NOT_HERO } from "./region.js";
export type { Idle, Indicator, RegionView, Rotation, WidgetView } from "./region.js";

export interface ZoneSetup {
  key: string;
  layoutId: string | null;
  regions: Record<string, Record<string, unknown>>;
  /** Absent or null: the layout's `header`, else `separate`. */
  header?: HeaderMode | null;
  /** Absent: `always`. */
  hubQr?: HubQrMode;
  /** Absent or null: the hero stays in the hero region. */
  heroRegion?: string | null;
  /** Other layouts' box settings (#923 D1); absent: none. */
  regionsByLayout?: Record<string, Record<string, Record<string, unknown>>>;
  /** The pool's widget types the zone leaves out (#923 D12). */
  poolExclude?: readonly string[];
}

export interface BuildInput {
  zone: ZoneSetup;
  windowLayoutId: string | null;
  themeLayouts: readonly Layout[];
  portrait: boolean;
  facts: ZoneFacts;
  /**
   * A showcase plays in the hero (src/compose/showcase.ts, the caller decides): `grow`, the zone
   * lets it grow; `keep`, it plays at its size. Absent: nothing is showcased.
   */
  showcase?: "grow" | "keep";
  /** The zone's scene's layout (D5): under a schedule window's, over the zone's own. */
  sceneLayoutId?: string | null;
  /** A living zone's shape (shape.ts): the layout a `living` id draws. */
  shapeId?: string;
  /** The hero's features the zone's scene switched off: the hero skips them. */
  heroOff?: readonly string[];
  /** The zone's hype phase (`display.hype.phase`), which weighs in on the pool (#923 D7). */
  hypePhase?: string | null;
}

/**
 * The widget a region shows at `nowMs`, or null when none takes part. A state's `order` is only
 * its own cycle's: later cycles follow the epoch, and a shuffle reshuffles each cycle with the
 * seed `region()` uses, and a pool box's graph places play the cycle's graphs, as the player does
 * between pushes (player/src/rotation.ts). A jump plays first (director.ts), over the rotation
 * running on underneath.
 */
export function shownAt(
  region: Pick<RegionView, "id" | "rotation" | "order" | "graphs"> & {
    widgets: readonly Pick<WidgetView, "widget" | "dwell_seconds" | "view">[];
  },
  zoneKey: string,
  nowMs: number,
): WidgetView | null {
  const jump = jumpAt(region.widgets, region.order, nowMs, region.rotation === "director");
  if (jump !== null) return (region.widgets[jump.index] as WidgetView | undefined) ?? null;
  const dwellMs = (i: number): number => (region.widgets[i]?.dwell_seconds ?? 0) * 1000;
  // A shuffled order is a permutation of the plain one, which lists the widgets in place order.
  const plain =
    region.rotation === "shuffle" ? [...region.order].sort((a, b) => a - b) : region.order;
  const cycleMs = plain.reduce((sum, i) => sum + dwellMs(i), 0);
  if (cycleMs <= 0) return null;
  const cycle = Math.floor(nowMs / cycleMs);
  const order =
    region.rotation === "shuffle" ? shuffled(plain, `${zoneKey}:${region.id}:${cycle}`) : plain;
  const shown = withGraphs(region, order, cycle);
  let end = cycle * cycleMs;
  for (const [p, i] of order.entries()) {
    end += dwellMs(i);
    if (nowMs < end) return (region.widgets[shown[p] as number] as WidgetView | undefined) ?? null;
  }
  return null;
}

/**
 * A box the zone, as set, leaves waiting while its statistics are empty, as they all are until
 * the bot has counted something: Studio's gallery note follows this, not the layout alone.
 */
export function waitsWhileEmpty(
  source: LayoutRegion,
  regions: BuildInput["zone"]["regions"],
): boolean {
  const setting = regions[source.id] ?? {};
  return (
    setting.hidden !== true && isWaiting(boxWidgets(source, regions), idleOf(setting), () => true)
  );
}

type Shares = ReadonlyMap<string, ReadonlySet<string>>;

const emptyIn =
  (input: BuildInput) =>
  (e: WidgetEntry): boolean =>
    viewOf(e.widget, e.props ?? {}, input.facts, e.embed ?? null).empty;

/** The pool's plan for a box (pool-box.ts), or null when it plays its layout's list. */
function planOf(
  source: LayoutRegion,
  layout: Layout,
  input: BuildInput,
  share?: ReadonlySet<string>,
): PoolPlan | null {
  const setting = input.zone.regions[source.id] ?? {};
  return poolPlan(source, roleOf(source.id, setting.role), setting, layout, {
    facts: input.facts,
    hypePhase: input.hypePhase ?? null,
    exclude: input.zone.poolExclude ?? [],
    isEmpty: emptyIn(input),
    ...(share === undefined ? {} : { share }),
  });
}

/** Each pool box's share of the live pool, at the boxes' areas as drawn (pool-share.ts). */
function sharesOf(boxes: readonly LayoutRegion[], layout: Layout, input: BuildInput): Shares {
  const empty = emptyIn(input);
  // The player shows one widget per screen: what a box outside the pool plays (zone-set
  // widgets, own-list roles, `pool: false`) is no pool box's to draw too, or it would sit in a
  // share the player then dedupes away, leaving the box on its logo.
  const elsewhere = new Set(
    boxes.flatMap((r) =>
      planOf(r, layout, input) === null
        ? boxWidgets(r, input.zone.regions).flatMap((e) => (empty(e) ? [] : [e.widget]))
        : [],
    ),
  );
  return poolShares(
    boxes.flatMap((r) => {
      const plan = planOf(r, layout, input);
      if (plan === null || plan.pinned) return [];
      const role = roleOf(r.id, input.zone.regions[r.id]?.role);
      // The hero places first on the screen (turns.ts, onePlace), so it never loses a widget to
      // a box outside the pool: it keeps its food item though the venue rail lists it too.
      const live = plan.entries.flatMap((e, i) =>
        plan.kinds[i] === "jump" ||
        plan.weights[i] === 0 ||
        empty(e) ||
        (role !== "hero" && elsewhere.has(e.widget)) ||
        // What is never a hero turn is another box's to play (the Pulse rail's Right now, #1105).
        (role === "hero" && NOT_HERO.has(e.widget))
          ? []
          : [{ type: e.widget, kind: plan.kinds[i] ?? "" }],
      );
      const home = r.widgets.map((e) => e.widget);
      return [{ id: r.id, hero: role === "hero", area: r.area, home, live }];
    }),
    layout.grid,
  );
}

/**
 * The boxes with nothing to show (waiting.ts): `forced` leave the composed state and give their
 * room away, a box of statistics of its own list while they are all empty, also as a pool box
 * the draft left without a share (#977); `spare` may, the other pool boxes the draft left
 * without, when their cells find a taker (`settled`). The hero never waits, nor a box with a pin
 * or a jump to show, nor one whose idle the zone set (`blank`, `next`, `collapse`) to keep it.
 */
function waitingIds(
  boxes: readonly LayoutRegion[],
  layout: Layout,
  input: BuildInput,
  shares: Shares,
): { forced: Set<string>; spare: string[] } {
  const empty = emptyIn(input);
  const forced = new Set<string>();
  const spare: string[] = [];
  for (const r of boxes) {
    const setting = input.zone.regions[r.id] ?? {};
    const idle = idleOf(setting);
    const statistics = isWaiting(boxWidgets(r, input.zone.regions), idle, empty);
    const plan = planOf(r, layout, input);
    if (plan === null) {
      if (statistics) forced.add(r.id);
      continue;
    }
    const jumps = plan.entries.some((e, i) => plan.kinds[i] === "jump" && !empty(e));
    const hero = roleOf(r.id, setting.role) === "hero";
    const none = (shares.get(r.id)?.size ?? 0) === 0;
    if (!none || idle !== "logo" || plan.pinned || jumps || hero) continue;
    if (statistics) forced.add(r.id);
    else spare.push(r.id);
  }
  return { forced, spare };
}

/**
 * The boxes as drawn and their shares. A box the draft leaves without a share waits; the room it
 * leaves changes the others' sizes and so what fits them, so the draft runs again on the result
 * until no other box is left without. A spare box waits only when the hero or a neighbour covers
 * its cells, the last in the draft's order first: never a blank hole for a logo box.
 */
function settled(
  swapped: readonly LayoutRegion[],
  layout: Layout,
  input: BuildInput,
): { placed: readonly LayoutRegion[]; shares: Shares } {
  const stacked = isUpright(layout);
  const placedWith = (waiting: ReadonlySet<string>): readonly LayoutRegion[] =>
    roomFor(
      swapped.filter((r) => !waiting.has(r.id)),
      swapped.filter((r) => waiting.has(r.id)),
      input,
    ) ??
    handedOver(swapped, waiting, stacked, (r) =>
      takesColumn(r, boxWidgets(r, input.zone.regions), layout.grid),
    );
  let waiting = new Set<string>();
  for (;;) {
    const placed = placedWith(waiting);
    const shares = sharesOf(placed, layout, input);
    const { forced, spare } = waitingIds(placed, layout, input, shares);
    const more = [...forced].filter((id) => !waiting.has(id));
    if (more.length > 0) {
      waiting = new Set([...waiting, ...more]);
      continue;
    }
    const taken = spare.reverse().find((id) => {
      const box = swapped.find((r) => r.id === id);
      const trial = placedWith(new Set([...waiting, id]));
      return box !== undefined && filledIn(box, trial);
    });
    if (taken === undefined) return { placed, shares };
    waiting = new Set([...waiting, taken]);
  }
}

/** A region as the zone sets it, drawn whole or as its parts. */
function regionsOf(
  source: LayoutRegion,
  layout: Layout,
  input: BuildInput,
  shares: Shares,
): RegionView[] {
  const setting = input.zone.regions[source.id] ?? {};
  const plan = planOf(source, layout, input, shares.get(source.id) ?? new Set());
  const entries = plan?.entries ?? boxWidgets(source, input.zone.regions);
  const role = roleOf(source.id, setting.role);
  const modes = {
    header: input.zone.header ?? layout.header ?? "separate",
    hubQr: input.zone.hubQr ?? "rotate",
  };
  const ids = new Set(layout.regions.map((r) => r.id));
  return partsOf(source, entries, role, modes, ids).map((part) =>
    region(
      part,
      source,
      setting,
      part.hubQr ? null : role,
      input,
      unitsWide(part.area, layout),
      plan,
    ),
  );
}

/** `_full` and `_overlay` cover the whole grid so a claim always has its place (layers 10, 11). */
function synthetic(id: "_full" | "_overlay", layout: Layout, at: Date): RegionView {
  return {
    id,
    role: id === "_full" ? "full" : "overlay",
    area: { column: 1, row: 1, columns: layout.grid.columns, rows: layout.grid.rows },
    layer: id === "_full" ? 10 : 11,
    rotation: "sequence",
    order: [],
    cycle_started_at: new Date(Math.floor(at.getTime() / 1000) * 1000).toISOString(),
    indicator: "off",
    idle: "blank",
    idle_view: null,
    widgets: [],
    claim: null,
  };
}

const holds = (a: Area, column: number, row: number): boolean =>
  column >= a.column && column < a.column + a.columns && row >= a.row && row < a.row + a.rows;

/** Every cell of `box` lies in a region of its layer, so the growth leaves none of them blank. */
function filledIn(box: LayoutRegion, regions: readonly LayoutRegion[]): boolean {
  const layer = regions.filter((r) => (r.layer ?? 0) === (box.layer ?? 0));
  for (let row = box.area.row; row < box.area.row + box.area.rows; row++) {
    for (let column = box.area.column; column < box.area.column + box.area.columns; column++) {
      if (!layer.some((r) => holds(r.area, column, row))) return false;
    }
  }
  return true;
}

/**
 * The waiting boxes' cells filled by the hero, grown as for a showcase, when that pauses no box
 * still drawn and leaves none of their cells blank (contracts/screen.md, The hero fills first);
 * else null, for the hand-over. A neighbour that took the cells instead stretched a box
 * made for three numbers over two thirds of the screen around one, and squeezed the hero into a
 * strip without its label (v8 rule 5). The hero grows within the drawn boxes' band only, so a
 * waiting box beyond that band would be left blank, not filled: its neighbour takes it then.
 */
function filledByHero(
  kept: readonly LayoutRegion[],
  waiting: readonly LayoutRegion[],
  input: BuildInput,
): readonly LayoutRegion[] | null {
  if (waiting.length === 0) return null;
  const filled = grown(kept, input.zone.regions);
  if (filled === null || filled.length !== kept.length) return null;
  return waiting.every((w) => filledIn(w, filled)) ? filled : null;
}

/**
 * Who takes the room (contracts/screen.md, A showcase goes first): a showcase the zone lets grow
 * grows the hero to the showcase size (sheet 10); one that plays at its size leaves the hero as
 * it is, so the waiting boxes hand over, since giving it their cells would grow it after all; only
 * without a showcase does the hero fill the waiting boxes' cells. Null: the hero keeps its size.
 */
function roomFor(
  kept: readonly LayoutRegion[],
  waiting: readonly LayoutRegion[],
  input: BuildInput,
): readonly LayoutRegion[] | null {
  if (input.showcase === "grow") return grown(kept, input.zone.regions);
  if (input.showcase === "keep") return null;
  return filledByHero(kept, waiting, input);
}

/**
 * The types with one event-wide source that the player keeps in one place (player/src/turns.ts,
 * `ONE_SOURCE`), less food: the hero's food item wins and the food box steps aside (#787 D7).
 */
const ONE_PLACE = new Set(["agenda_timeline", "leaderboard", "now_playing", "stats"]);

/**
 * The types another box plays as its only item (#787 D7, addition of 2026-11-26): the hero skips
 * them, as a box with nothing else to show would otherwise give its turn to its idle logo (the
 * Dashboard's Right now box during the hero's numbers).
 */
function soleElsewhere(regions: readonly RegionView[]): string[] {
  const types = regions
    .filter((r) => r.role !== "hero")
    .map((r) => new Set(r.order.map((i) => r.widgets[i]?.widget)))
    .flatMap((t) => (t.size === 1 ? [...t] : []));
  return [...new Set(types)].filter((t): t is string => t !== undefined && ONE_PLACE.has(t));
}

export function buildRegions(given: BuildInput): { layout: Layout; regions: RegionView[] } {
  const by = playsBy(given.windowLayoutId, given.sceneLayoutId ?? null, given.zone.layoutId);
  const layout = chooseLayout({
    windowLayoutId: given.windowLayoutId,
    sceneLayoutId: given.sceneLayoutId ?? null,
    zoneLayoutId: given.zone.layoutId,
    themeLayouts: given.themeLayouts,
    portrait: given.portrait,
    heroSeconds: given.facts.times?.hero_turn_seconds,
    shapeId: given.shapeId,
    settingsOf: (id) => boxSettingsFor(given.zone, { id }, by),
  });
  // From here on `zone.regions` are the drawn layout's own settings (#923 D2), a window's or a
  // scene's for its layout, the zone's own only for what the living rule chose (box-settings.ts).
  const input = { ...given, zone: { ...given.zone, regions: boxSettingsFor(given.zone, layout, by) } }; // prettier-ignore
  // The zone's boxes first, then the trade, then the waiting boxes leave, then the hero grows or,
  // when it does not, the waiting boxes' hand-over; parts last (contracts/screen.md, Order).
  const boxes = foldedLine(
    placedBoxes(layout, input.zone.regions),
    (r) => boxWidgets(r, input.zone.regions),
    layout.grid,
  );
  const swapped = traded(boxes, input.zone.regions, input.zone.heroRegion ?? null);
  const { placed, shares } = settled(swapped, layout, input);
  const built = placed.flatMap((r) => regionsOf(r, layout, input, shares));
  const sole = soleElsewhere(built);
  const regions =
    sole.length === 0
      ? built
      : placed.flatMap((r) =>
          regionsOf(r, layout, { ...input, heroOff: [...(input.heroOff ?? []), ...sole] }, shares),
        );
  return {
    layout,
    regions: [
      ...regions,
      synthetic("_full", layout, input.facts.now),
      synthetic("_overlay", layout, input.facts.now),
    ],
  };
}
