/**
 * What a box with no list of its own plays (contracts/screen.md, The pool; #923 D4, D5, D7, D12):
 * its pin while the pin has something, else the zone's pool widgets that fit the box, weighed by
 * the moment. Null: the box plays its layout's list (a box that keeps it, or one too small for any
 * pool widget, as Hero's one-row rail).
 */
import type { Layout, LayoutRegion, Role, WidgetEntry } from "./layouts.js";
import { JUMP_ONLY, POOL, boxPixels, fits, poolBox, poolKey } from "./pool.js";
import type { PoolWidget } from "./pool.js";
import { weightOf } from "./pool-weights.js";
import type { WeightInputs } from "./pool-weights.js";
import type { ZoneFacts } from "./widgets.js";

export interface PoolPlan {
  entries: WidgetEntry[];
  /** Per entry, its weight a cycle (pool-order.ts); a pin's single entry weighs 1. */
  weights: number[];
  kinds: string[];
  /** True while the pin shows: the box is no pool box then, for news and variety alike. */
  pinned: boolean;
}

export interface PoolContext {
  facts: ZoneFacts;
  hypePhase: string | null;
  exclude: readonly string[];
  /** Whether an entry has nothing to show now (viewOf's `empty`). */
  isEmpty: (entry: WidgetEntry) => boolean;
  /**
   * The box's share of the live pool (pool-share.ts): the widget types it alone plays; the rest
   * that fit it weigh 0. Absent: the whole fitting pool, as the draft itself reads it.
   */
  share?: ReadonlySet<string>;
}

const isEntry = (v: unknown): v is WidgetEntry =>
  typeof v === "object" && v !== null && typeof (v as { widget?: unknown }).widget === "string";

export function poolPlan(
  source: LayoutRegion,
  role: Role | null,
  setting: Record<string, unknown>,
  layout: Layout,
  ctx: PoolContext,
): PoolPlan | null {
  if (!poolBox(source, role, setting)) return null;
  const pin = setting.pin;
  if (isEntry(pin) && !ctx.isEmpty(pin)) {
    return { entries: [pin], weights: [1], kinds: [pin.widget], pinned: true };
  }
  const box = boxPixels(source.area, layout);
  const fitting = POOL.filter((p) => fits(p, box));
  if (fitting.length === 0) return null;
  // A live widget outside the box's share weighs 0: it fits, but another box plays it. An empty
  // one keeps its weight, so `skip_empty: false` still shows it.
  const mine = (p: PoolWidget) =>
    ctx.share === undefined ||
    ctx.share.has(p.widget) ||
    ctx.isEmpty({ widget: p.widget, ...(p.props ? { props: { ...p.props } } : {}) });
  const f = ctx.facts;
  const inputs: WeightInputs = {
    now: f.now,
    hypePhase: ctx.hypePhase,
    phase: f.phase ?? null,
    nextStarts: (f.agenda?.next ?? []).map((i) => i.starts_at),
    closes: (f.food?.orders ?? [])
      .filter((o) => o.state === "open" && o.closes_at !== null)
      .map((o) => o.closes_at as string),
    home: source.widgets.map((e) => poolKey(e.widget, e.props)),
    exclude: ctx.exclude,
    hero: role === "hero",
  };
  const entries = fitting.map((p): WidgetEntry => ({
    widget: p.widget,
    ...(p.props ? { props: { ...p.props } } : {}),
  }));
  const jumps = source.widgets.filter((e) => JUMP_ONLY.has(e.widget));
  return {
    entries: [...entries, ...jumps],
    weights: [
      ...fitting.map((p) => (mine(p) ? weightOf(poolKey(p.widget, p.props), p.widget, inputs) : 0)),
      ...jumps.map(() => 1),
    ],
    kinds: [...fitting.map((p) => p.kind), ...jumps.map(() => "jump")],
    pinned: false,
  };
}
