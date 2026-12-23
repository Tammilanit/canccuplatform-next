/**
 * One region of the composed state as the zone sets it (contracts/screen.md, The Pulse options):
 * its widgets with their dwell and view, its rotation and its cycle on the epoch, and for a pool
 * box the pool's weighed order (#923 D6). Split from build.ts, which lays the regions out.
 */
import type { BuildInput } from "./build.js";
import type { Claim } from "./claims.js";
import { directorOrder } from "./director.js";
import type { Area, LayoutRegion, Props, Role } from "./layouts.js";
import type { Part } from "./parts.js";
import type { PoolPlan } from "./pool-box.js";
import { poolOrder } from "./pool-order.js";
import { shuffled } from "./seeded.js";
import { DEFAULT_TIMES } from "./times.js";
import { BOT_LATE_MS, BOT_TYPES } from "./fresh.js";
import { countdownFields, viewOf } from "./widgets.js";
import type { View } from "./widgets.js";

export interface WidgetView {
  widget: string;
  template: string | null;
  embed: string | null;
  dwell_seconds: number;
  stale_after_seconds: number | null;
  view: View;
  /** Present only as `false`: the organiser switched it off (#787 D3). */
  enabled?: false;
  /** When its notable content last changed, while that is news (news.ts, #923 D10). */
  news_at?: string;
}

export type Idle = "logo" | "blank" | "collapse" | "next";
export type Rotation = "sequence" | "shuffle" | "director";
export type Indicator = "line" | "ring" | "off";

export interface RegionView {
  id: string;
  role: Role | null;
  area: Area;
  layer: number;
  rotation: Rotation;
  order: number[];
  /** A pool box's graphs, when more than one (#1257): `order` names the first for them all. */
  graphs?: number[];
  cycle_started_at: string;
  /** How the screen shows the hero's turn (The Director). */
  indicator: Indicator;
  idle: Idle;
  idle_view: { widget: "countdown"; view: View } | null;
  widgets: WidgetView[];
  /** Placed afterwards, from the zone's active overrides (claims.ts). */
  claim: Claim | null;
}

/** A box's turn where nothing names one: the event's `box_turn_seconds` (times.ts) by default. */
export const DEFAULT_DWELL_S = DEFAULT_TIMES.box_turn_seconds;
/** The types drawn inside a box over its turns rather than taking one (#919, widgets.md). */
export const CHIPS: ReadonlySet<string> = new Set(["next_chip"]);
/**
 * Never a turn of the hero (#1105, the PO): Right now's few numbers are too sparse at hero size, so
 * a zone or layout that lists it there goes on to its next item. It stays a rail and Dashboard box.
 */
export const NOT_HERO: ReadonlySet<string> = new Set(["stats"]);
const IDLES: readonly Idle[] = ["logo", "blank", "collapse", "next"];
const ROTATIONS: readonly Rotation[] = ["sequence", "shuffle", "director"];
const INDICATORS: readonly Indicator[] = ["line", "ring", "off"];

export const clampDwell = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isInteger(value)
    ? Math.min(3600, Math.max(5, value))
    : undefined;

/** The longest run of the slideshow the hero plays in one turn (#787 D6a). */
const RUN_MAX_S = 300;

/** The slideshow's turn in the hero: one run, at most 5 minutes; undefined while unknown. */
const runDwell = (widget: string, facts: BuildInput["facts"]): number | undefined => {
  const run = widget === "playlist" ? (facts.playlistRun ?? facts.playlist?.run_seconds) : null;
  return typeof run === "number" ? Math.min(RUN_MAX_S, Math.max(5, Math.ceil(run))) : undefined;
};

export const idleOf = (setting: Record<string, unknown>): Idle =>
  IDLES.includes(setting.idle as Idle) ? (setting.idle as Idle) : "logo";

/**
 * `order` with each graph place (the first graph's) on the graph of its turn in `cycle`: the
 * graphs take their turns one after another, counted on the epoch (#1257), as the player counts
 * them (player/src/rotation.ts).
 */
export function withGraphs(
  region: Pick<RegionView, "graphs">,
  order: readonly number[],
  cycle: number,
): number[] {
  const graphs = region.graphs ?? [];
  const slot = graphs[0];
  if (graphs.length < 2 || slot === undefined) return [...order];
  let k = cycle * order.filter((i) => i === slot).length;
  return order.map((i) => (i === slot ? (graphs[k++ % graphs.length] as number) : i));
}

export function region(
  part: Part,
  source: LayoutRegion,
  setting: Record<string, unknown>,
  role: Role | null,
  input: BuildInput,
  wide: number,
  plan: PoolPlan | null = null,
): RegionView {
  const entries = part.entries;
  const zoneDwell = clampDwell(setting.dwell_seconds);
  const widgets = entries.map((entry): WidgetView => {
    const props: Props = entry.props ?? {};
    return {
      widget: entry.widget,
      template: entry.template ?? null,
      embed: entry.embed ?? null,
      dwell_seconds:
        clampDwell(props.dwell_seconds) ??
        (role === "hero" ? runDwell(entry.widget, input.facts) : undefined) ??
        zoneDwell ??
        clampDwell(source.rotate_seconds) ??
        input.facts.times?.box_turn_seconds ??
        DEFAULT_DWELL_S,
      // The bot's boxes dim 2 minutes after its last count (fresh.ts, #1493).
      stale_after_seconds: BOT_TYPES.has(entry.widget) ? BOT_LATE_MS / 1000 : null,
      view: viewOf(entry.widget, props, input.facts, entry.embed ?? null, wide),
      ...(entry.enabled === false ? { enabled: false as const } : {}),
    };
  });
  const skipEmpty = setting.skip_empty !== false;
  const off = new Set(role === "hero" ? [...NOT_HERO, ...(input.heroOff ?? [])] : []);
  // A chip is drawn inside the box over its turns (#919), never a turn of its own. A milestone
  // has a card only for 5 minutes after a mark, else it is skipped whatever `skip_empty` says
  // (#1328): it is on every built-in rail, and was an empty turn each cycle.
  const sequence = widgets.flatMap((w, i) =>
    ((skipEmpty || w.widget === "milestone") && w.view.empty) ||
    off.has(w.widget) ||
    w.enabled === false ||
    CHIPS.has(w.widget) ||
    plan?.weights[i] === 0
      ? []
      : [i],
  );
  // The hero's features are the Director's to pick (sheet 13), unless the zone says otherwise.
  // A pool box is the Director's to pick too (#923 D12), as the hero always was.
  const rotation =
    ROTATIONS.find((r) => r === setting.rotation) ??
    (role === "hero" || (plan !== null && !plan.pinned) ? "director" : "sequence");
  const pooling = rotation === "director" && plan !== null && !plan.pinned;
  // The pool's graphs (#987) take one widget's turns between them (#1257): the first stands for
  // them all in the cycle, and each of its turns plays the next graph. They share a dwell, so the
  // cycle's length is the same whichever plays.
  const graphs = pooling ? sequence.filter((i) => widgets[i]?.widget === "activity_graph") : [];
  const others = new Set(graphs.slice(1));
  // A pool box's cycle may hold a widget more than once (pool-order.ts), so it is the cycle's sum.
  const pooled = pooling
    ? poolOrder(
        sequence
          .filter((i) => !others.has(i))
          .map((i) => ({
            index: i,
            kind: plan.kinds[i] ?? "",
            weight: plan.weights[i] ?? 1,
          })),
        `${input.zone.key}:${part.id}`,
      )
    : null;
  // Cycles are anchored on the epoch, not on a save or a boot, so all screens of a zone show the
  // same widget at the same moment, also after a reload and offline.
  const cycleMs =
    (pooled ?? sequence).reduce((sum, i) => sum + (widgets[i] as WidgetView).dwell_seconds, 0) *
    1000;
  const nowMs = input.facts.now.getTime();
  const cycle = cycleMs === 0 ? 0 : Math.floor(nowMs / cycleMs);
  const idle = idleOf(setting);
  const next = idle === "next" ? countdownFields(input.facts) : null;
  return {
    id: part.id,
    role,
    area: part.area,
    layer: source.layer ?? 0,
    rotation,
    order:
      rotation === "shuffle"
        ? shuffled(sequence, `${input.zone.key}:${part.id}:${cycle}`)
        : rotation === "director"
          ? (pooled ?? directorOrder(widgets, sequence, Array.isArray(setting.widgets)))
          : sequence,
    // The graph each place plays is the player's to count on the epoch (rotation.ts), so `order`
    // stays the same over the cycles and every screen of a zone agrees between pushes.
    ...(graphs.length > 1 ? { graphs } : {}),
    cycle_started_at: new Date(cycle * cycleMs).toISOString(),
    indicator: INDICATORS.find((i) => i === setting.indicator) ?? "line",
    idle,
    idle_view:
      next === null
        ? null
        : { widget: "countdown", view: { ...next, qr: null, stale: false, empty: false } },
    widgets,
    claim: null,
  };
}
