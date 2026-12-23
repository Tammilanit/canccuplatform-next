/**
 * A living zone's shape in a compose (#1496; contracts/screen.md, The living layout): the rule's
 * wish from the zone's facts (living.ts), the stored row stepped (shape-step.ts) and written by the
 * live compose only (shape-store.ts), the takeover of a big moment, and `display.shape`.
 */
import { tenantKey } from "@lanstage/kit";
import type { Db } from "../db.js";
import type { Kv } from "../kv.js";
import { chooseLayout, themeLayouts } from "./layouts.js";
import type { Layout } from "./layouts.js";
import { LIVING, SHAPES } from "./layouts-living.js";
import type { Shape } from "./layouts-living.js";
import { isLate, liveCount, wantedShape } from "./living.js";
import type { Wanted } from "./living.js";
import { POOL_TYPES } from "./pool.js";
import type { RegionView } from "./region.js";
import { showcases } from "./showcase.js";
import { applyHolds, changePlan } from "./shape-hold.js";
import { nextShape, photoTakeover } from "./shape-step.js";
import type { Orientation, Pending, ShapeRow } from "./shape-step.js";
import { readShape, sameRow, writeShape } from "./shape-store.js";
import { viewOf } from "./widgets.js";
import type { AgendaItem, ZoneFacts } from "./widgets.js";

const HIGHLIGHT_SOON_MS = 2 * 3600_000;
const SEEN_KEEP_MS = 10 * 60_000;

/** The layout id a zone plays by: a schedule window's, a scene's, else its own (chooseLayout's order). */
export const playsBy = (window: string | null, scene: string | null, zone: string | null) =>
  window ?? scene ?? zone;

/** The pool types the rule counts: read for a living zone, whichever shape plays. */
export const countedTypes = (exclude: readonly string[]): string[] =>
  POOL_TYPES.filter((t) => !exclude.includes(t));

/**
 * What the hero shows that takes a living zone over (decision 4): a showcase (showcase.ts); null:
 * nothing. A photo's pop and the built-in hero's featured photo are keyed by their slot's start and
 * URL, so one pop takes over once per the minimum time (photoTakeover).
 */
export function takeoverOf(regions: readonly RegionView[]): { photo: string | null } | null {
  const hero = regions.find((r) => r.role === "hero");
  if (hero === undefined) return null;
  const shown = hero.widgets.filter(showcases);
  if (hero.claim !== null || shown.some((w) => w.widget === "hot_game")) return { photo: null };
  const pop = shown[0];
  if (pop === undefined) return null;
  const since = pop.widget === "photo" ? pop.view.featured_since : pop.view.since;
  return { photo: `${String(since)} ${String(pop.view.url)}` };
}

export interface ShapeInput {
  db: Db;
  kv: Kv;
  zoneKey: string;
  epoch: string;
  /** False for every preview: it reads the row and writes nothing. */
  writes: boolean;
  /** The row the zone's own transaction read (null: none); absent: the step reads it. */
  stored?: ShapeRow | null;
  /** A preview at another time: the rule's shape then, with no minimum time. */
  previewAt: boolean;
  nowMs: number;
  minMs: number;
  facts: ZoneFacts;
  items: readonly AgendaItem[];
  exclude: readonly string[];
  sceneQuiet: boolean;
  /** The zone's `grow_for_showcase`: off, a big moment plays at the hero's size in the shape. */
  grow: boolean;
  hype: { phase: string; item: string | null } | null;
  /** The regions drawn now per orientation, for the turns and the takeover. */
  drawn: Record<Orientation, readonly RegionView[]>;
  layoutOf: (shape: Shape, o: Orientation) => Layout;
}

export interface ShapeResult {
  /** The shape each orientation draws, One big under a takeover. */
  draw: Record<Orientation, Shape>;
  pending: Pending | null;
  takeover: boolean;
  wanted: Wanted;
  row: ShapeRow;
  changeAt: number | null;
}

const runs = (i: AgendaItem, at: number) =>
  Date.parse(i.starts_at) <= at && (i.ends_at === null || Date.parse(i.ends_at) > at);

/** The rule's wish from the zone's facts (plan D1), and the live count's memory of a minute. */
async function wish(input: ShapeInput, current: Shape | null): Promise<Wanted> {
  const { facts, nowMs } = input;
  const types = countedTypes(input.exclude).map((type) => ({ type, empty: viewOf(type, {}, facts).empty })); // prettier-ignore
  const seenKey = tenantKey("screen", "living", "seen", input.zoneKey);
  const raw = await input.kv.get(seenKey);
  const seen = new Map<string, number>(raw === null ? [] : (JSON.parse(raw) as [string, number][]));
  const live = liveCount(types, [], seen, nowMs);
  if (input.writes) {
    for (const t of types) if (!t.empty) seen.set(t.type, nowMs);
    await input.kv.set(seenKey, JSON.stringify([...seen]), SEEN_KEEP_MS);
  }
  const running = input.items.filter((i) => runs(i, nowMs));
  const lead = running.find((i) => i.kind === "ceremony") ?? running.find((i) => i.kind === "tournament"); // prettier-ignore
  const soon = input.items.some((i) => {
    const s = Date.parse(i.starts_at);
    return (i.kind === "tournament" || i.kind === "ceremony") && s > nowMs && s - nowMs <= HIGHLIGHT_SOON_MS; // prettier-ignore
  });
  return wantedShape({
    live,
    phase: facts.phase,
    sceneQuiet: input.sceneQuiet,
    hype: input.hype?.phase ?? null,
    item: input.hype?.item ?? lead?.title ?? null,
    ceremony: running.some((i) => i.kind === "ceremony"),
    tournament: running.some((i) => i.kind === "tournament"),
    slideshow: !input.exclude.includes("playlist") && !viewOf("playlist", {}, facts).empty,
    highlightWithin2h: soon,
    late: isLate(nowMs, facts.timeZone),
    current,
  });
}

/** Reads, steps and (live only) stores the zone's shape; a lost write composes from the winner's row. */
export async function shapeFor(input: ShapeInput): Promise<ShapeResult> {
  const read = () => input.db.tenant((c) => readShape(c, input.zoneKey, input.epoch));
  let stored = input.stored !== undefined ? input.stored : await read();
  const wanted = await wish(input, stored?.shape ?? null);
  const plan = (to: Shape) => {
    const l = changePlan(input.drawn.landscape, input.layoutOf(to, "landscape"), input.nowMs);
    const p = changePlan(input.drawn.portrait, input.layoutOf(to, "portrait"), input.nowMs);
    return { at: { landscape: l.at, portrait: p.at }, holds: { landscape: l.holds, portrait: p.holds } }; // prettier-ignore
  };
  const shown = input.grow ? (takeoverOf(input.drawn.landscape) ?? takeoverOf(input.drawn.portrait)) : null; // prettier-ignore
  for (let attempt = 0; ; attempt++) {
    if (input.previewAt) stored = null;
    // A photo that may not take over plays at the hero's size: it neither holds back nor drops a
    // change, so only a real takeover counts as a showcase for the step.
    const memory = { photo_key: stored?.photo_key ?? null, photo_at: stored?.photo_at ?? null };
    const photo = shown?.photo != null ? photoTakeover(memory, shown.photo, input.nowMs, input.minMs) : null; // prettier-ignore
    const takeover = shown !== null && (photo?.allowed ?? true);
    let step = nextShape(stored, wanted.shape, input.nowMs, plan, input.minMs, takeover);
    if (photo !== null) step = { ...step, row: { ...step.row, ...photo.row } };
    // A row that stays is not written: no transaction of its own (writeShape's compare-and-set).
    const kept = stored !== null && sameRow(stored, step.row);
    const done = !input.writes || input.previewAt || kept || (await input.db.tenant((c) => writeShape(c, input.zoneKey, input.epoch, stored, step.row))); // prettier-ignore
    if (done || attempt === 1) {
      const big = { landscape: "big", portrait: "big" } as const;
      return { draw: takeover ? big : step.draw, pending: step.row.pending, takeover, wanted, row: step.row, changeAt: step.changeAt }; // prettier-ignore
    }
    stored = await read();
  }
}

/** `display.shape` (contracts/screen.md, Composed state): what plays and why, in the crew's words' terms. */
export function shapeDisplay(
  living: ShapeResult | null,
  held: { layoutId: string; why: "held" | "window" | "scene" },
): Record<string, unknown> {
  if (living === null) return { layout_id: held.layoutId, living: false, why: held.why, item: null, since: null, next: null }; // prettier-ignore
  const { draw, takeover, wanted, row, pending } = living;
  return {
    layout_id: SHAPES[draw.landscape].landscape,
    living: true,
    // The shape playing and the wish differ while a change waits for its time: "changing".
    why: takeover ? "showcase" : row.shape === wanted.shape ? wanted.why : "changing",
    item: wanted.item,
    since: new Date(row.since).toISOString(),
    next: pending === null ? null : { layout_id: SHAPES[pending.shape].landscape, at: new Date(pending.at.landscape).toISOString() }, // prettier-ignore
  };
}

export { LIVING };

/** What the stored row draws before this compose steps it (the first build's shape). */
export function drawnNow(
  row: ShapeRow | null,
  nowMs: number,
): { draw: Record<Orientation, Shape>; pending: Pending | null } {
  // prettier-ignore
  const p = row?.pending ?? null;
  const at = (o: Orientation): Shape => (p !== null && nowMs >= p.at[o] ? p.shape : (row?.shape ?? "big")); // prettier-ignore
  return { draw: { landscape: at("landscape"), portrait: at("portrait") }, pending: p };
}

/**
 * Whether the shape step leaves what a build draws as it was: the shapes and a pending change's
 * holds (withHolds). Then the views built before it stand, with no third build.
 */
export const sameDraw = (
  a: { draw: Record<Orientation, Shape>; pending: Pending | null },
  b: { draw: Record<Orientation, Shape>; pending: Pending | null },
): boolean =>
  a.draw.landscape === b.draw.landscape &&
  a.draw.portrait === b.draw.portrait &&
  (a.pending === b.pending || JSON.stringify(a.pending) === JSON.stringify(b.pending));

/** The held boxes of a pending change play only their widget until its T (shape-hold.ts). */
export function withHolds<V extends { regions: RegionView[] }>(
  shaping: { pending: Pending | null },
  portrait: boolean,
  nowMs: number,
  view: V,
): V {
  const p = shaping.pending;
  const o: Orientation = portrait ? "portrait" : "landscape";
  return p === null ? view : { ...view, regions: applyHolds(view.regions, p.holds[o], nowMs, p.at[o]) }; // prettier-ignore
}

/** Why a zone that is not living plays its layout: a schedule window, a scene, or the crew's hold. */
export const heldWhy = (
  read: { windowLayout: string | null; told: { scene: { layout?: string | null } | null } },
  layoutId: string,
): { layoutId: string; why: "held" | "window" | "scene" } => ({
  layoutId,
  why: read.windowLayout !== null ? "window" : (read.told.scene?.layout ?? null) !== null ? "scene" : "held", // prettier-ignore
});

/** The shape step's input from composeZone's reads. */
export function shapeInput(
  deps: { db: Db; kv: Kv; settings: { get: (key: string, fallback: number) => unknown } },
  read: {
    zone: { key: string; epoch: string; pool?: { exclude?: string[] } | null; grow_for_showcase: boolean }; // prettier-ignore
    shape: ShapeRow | null;
    told: { scene: { quiet?: boolean } | null; hype: { phase: string; item: { title: string | null } | null } | null }; // prettier-ignore
  },
  o: {
    facts: ZoneFacts;
    items: readonly AgendaItem[];
    views: Record<Orientation, { regions: readonly RegionView[] }>;
    theme: { layouts?: unknown } | null | undefined;
    writes: boolean;
    previewAt: boolean;
    nowMs: number;
  },
): ShapeInput {
  const minutes = deps.settings.get("shape_min_minutes", 10);
  const hype = read.told.hype ?? null;
  const tourneyHype = o.facts.tourney?.phase?.hype ?? null;
  const theme = themeLayouts(o.theme?.layouts);
  return {
    db: deps.db,
    kv: deps.kv,
    zoneKey: read.zone.key,
    epoch: read.zone.epoch,
    writes: o.writes,
    stored: read.shape,
    previewAt: o.previewAt,
    nowMs: o.nowMs,
    minMs: (typeof minutes === "number" && minutes >= 1 ? Math.min(60, minutes) : 10) * 60_000,
    facts: o.facts,
    items: o.items,
    exclude: read.zone.pool?.exclude ?? [],
    sceneQuiet: read.told.scene?.quiet === true,
    grow: read.zone.grow_for_showcase,
    hype: hype !== null ? { phase: hype.phase, item: hype.item?.title ?? null } : tourneyHype !== null ? { phase: tourneyHype, item: null } : null, // prettier-ignore
    drawn: { landscape: o.views.landscape.regions, portrait: o.views.portrait.regions },
    layoutOf: (shape, orientation) =>
      chooseLayout({ windowLayoutId: null, zoneLayoutId: LIVING, shapeId: shape, themeLayouts: theme, portrait: orientation === "portrait", heroSeconds: o.facts.times?.hero_turn_seconds }), // prettier-ignore
  };
}
