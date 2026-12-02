/**
 * The composed state's regions (contracts/screen.md, The Pulse options and Composed state): a
 * pure function of the zone, the layout and what the sources said, so every screen of a zone
 * gets the same answer and the rules are tested without a stack.
 */
import { boxSettingsFor } from "./box-settings.js";
import { boxWidgets, placedBoxes } from "./boxes.js";
import { jumpAt } from "./director.js";
import { chooseLayout, roleOf, unitsWide } from "./layouts.js";
import type { Area, Layout, LayoutRegion, WidgetEntry } from "./layouts.js";
import { partsOf } from "./parts.js";
import { poolPlan } from "./pool-box.js";
import type { PoolPlan } from "./pool-box.js";
import { shuffled } from "./seeded.js";
import type { HeaderMode, HubQrMode } from "./parts.js";
import { grown, traded } from "./showcase.js";
import { handedOver, isWaiting } from "./waiting.js";
import { viewOf } from "./widgets.js";
import type { ZoneFacts } from "./widgets.js";

import { idleOf, region } from "./region.js";
import type { RegionView, WidgetView } from "./region.js";

export { CHIPS, DEFAULT_DWELL_S } from "./region.js";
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
  /** The hero's features the zone's scene switched off: the hero skips them. */
  heroOff?: readonly string[];
  /** The zone's hype phase (`display.hype.phase`), which weighs in on the pool (#923 D7). */
  hypePhase?: string | null;
}

/**
 * The widget a region shows at `nowMs`, or null when none takes part. A state's `order` is only
 * its own cycle's: later cycles follow the epoch, and a shuffle reshuffles each cycle with the
 * seed `region()` uses, as the player does between pushes (player/src/rotation.ts). A jump plays
 * first (director.ts), over the rotation running on underneath.
 */
export function shownAt(
  region: Pick<RegionView, "id" | "rotation" | "order"> & {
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
  let end = cycle * cycleMs;
  for (const i of order) {
    end += dwellMs(i);
    if (nowMs < end) return (region.widgets[i] as WidgetView | undefined) ?? null;
  }
  return null;
}

/**
 * A box the zone, as set, leaves waiting while its statistics are empty, as they all are until
 * their source comes (#389): Studio's gallery note follows this, not the layout alone.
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

const emptyIn =
  (input: BuildInput) =>
  (e: WidgetEntry): boolean =>
    viewOf(e.widget, e.props ?? {}, input.facts, e.embed ?? null).empty;

/** The pool's plan for a box (pool-box.ts), or null when it plays its layout's list. */
function planOf(source: LayoutRegion, layout: Layout, input: BuildInput): PoolPlan | null {
  const setting = input.zone.regions[source.id] ?? {};
  return poolPlan(source, roleOf(source.id, setting.role), setting, layout, {
    facts: input.facts,
    hypePhase: input.hypePhase ?? null,
    exclude: input.zone.poolExclude ?? [],
    isEmpty: emptyIn(input),
  });
}

/**
 * The boxes still waiting for their source (waiting.ts). The boxes of statistics whose own picks
 * are empty take the pool only while the screen has a live pool widget to spare for each of them,
 * beyond the other pool boxes' share (#923 D9): one widget once a screen (D11) would otherwise
 * leave three boxes of a new event's Dashboard on the logo. Else all of them wait: with only some
 * waiting, the hero cannot fill their cells and a neighbour stretched over them draws its widget
 * as a strip in a box made for three (contracts/screen.md, The hero fills first).
 * A live widget counts by its type, as the screen tells two apart (player/src/pool-place.ts): it
 * shows one countdown at a time, tonight's highlight or the next item's.
 */
function waitingIds(
  boxes: readonly LayoutRegion[],
  layout: Layout,
  input: BuildInput,
): Set<string> {
  const empty = emptyIn(input);
  const out = new Set<string>();
  const live = new Set<string>();
  const candidates: string[] = [];
  let drawing = 0;
  for (const r of boxes) {
    const idle = idleOf(input.zone.regions[r.id] ?? {});
    const list = boxWidgets(r, input.zone.regions);
    const plan = planOf(r, layout, input);
    if (plan === null) {
      if (isWaiting(list, idle, empty)) out.add(r.id);
      continue;
    }
    plan.entries.forEach((e, i) => {
      if (!plan.pinned && plan.weights[i] !== 0 && !empty(e)) live.add(e.widget);
    });
    if (!plan.pinned && isWaiting(list, idle, empty)) candidates.push(r.id);
    else drawing++;
  }
  if (live.size - drawing < candidates.length) for (const id of candidates) out.add(id);
  return out;
}

/** A region as the zone sets it, drawn whole or as its parts. */
function regionsOf(source: LayoutRegion, layout: Layout, input: BuildInput): RegionView[] {
  const setting = input.zone.regions[source.id] ?? {};
  const plan = planOf(source, layout, input);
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
  const layout = chooseLayout({
    windowLayoutId: given.windowLayoutId,
    sceneLayoutId: given.sceneLayoutId ?? null,
    zoneLayoutId: given.zone.layoutId,
    themeLayouts: given.themeLayouts,
    portrait: given.portrait,
  });
  // From here on `zone.regions` are the drawn layout's own settings (#923 D2).
  const input = { ...given, zone: { ...given.zone, regions: boxSettingsFor(given.zone, layout) } };
  // The zone's boxes first, then the trade, then the waiting boxes leave, then the hero grows or,
  // when it does not, the waiting boxes' hand-over; parts last (contracts/screen.md, Order).
  const boxes = placedBoxes(layout, input.zone.regions);
  const swapped = traded(boxes, input.zone.regions, input.zone.heroRegion ?? null);
  const waiting = waitingIds(swapped, layout, input);
  const kept = swapped.filter((r) => !waiting.has(r.id));
  const growth = roomFor(
    kept,
    swapped.filter((r) => waiting.has(r.id)),
    input,
  );
  const placed = growth ?? handedOver(swapped, waiting);
  const built = placed.flatMap((r) => regionsOf(r, layout, input));
  const sole = soleElsewhere(built);
  const regions =
    sole.length === 0
      ? built
      : placed.flatMap((r) =>
          regionsOf(r, layout, { ...input, heroOff: [...(input.heroOff ?? []), ...sole] }),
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
