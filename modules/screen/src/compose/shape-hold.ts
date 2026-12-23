/**
 * No change in the middle of a turn (#1496, plan D2): when a change falls due, T is the hero's
 * first turn end no earlier than the end of the current turn of every box that leaves the shape
 * or changes its area; each such box whose turn ends sooner keeps its widget until T, a longer
 * turn, never a cut.
 */
import { createHash } from "node:crypto";
import type { Area, Layout } from "./layouts.js";
import type { RegionView, WidgetView } from "./region.js";
import type { Held, Holds } from "./shape-step.js";

const turnsOf = (r: RegionView): { index: number; ms: number }[] =>
  r.order.map((index) => ({ index, ms: (r.widgets[index]?.dwell_seconds ?? 0) * 1000 }));

/** The turn playing at `at` in the region's cycle: its widget and its end; null: it never turns. */
export function turnAt(r: RegionView, at: number): { index: number; end: number } | null {
  const turns = turnsOf(r);
  const cycle = turns.reduce((s, t) => s + t.ms, 0);
  if (turns.length < 2 || cycle <= 0) return null;
  const start = Date.parse(r.cycle_started_at);
  const elapsed = (((at - start) % cycle) + cycle) % cycle;
  let edge = 0;
  for (const t of turns) {
    edge += t.ms;
    if (elapsed < edge) return { index: t.index, end: at - elapsed + edge };
  }
  return null;
}

const sameArea = (a: Area, b: Area) =>
  a.column === b.column && a.row === b.row && a.columns === b.columns && a.rows === b.rows;

/** The change to `next` planned on the regions drawn now: its T and the boxes held to it. */
export function changePlan(
  regions: readonly RegionView[],
  next: Layout,
  nowMs: number,
): { at: number; holds: Holds } {
  const moving = regions.filter((r) => {
    const to = next.regions.find((n) => n.id === r.id);
    return r.role !== "header" && r.role !== "ticker" && (to === undefined || !sameArea(to.area, r.area)); // prettier-ignore
  });
  const ends = moving.map((r) => ({ r, turn: turnAt(r, nowMs) }));
  const last = Math.max(nowMs, ...ends.map((e) => e.turn?.end ?? nowMs));
  const hero = regions.find((r) => r.role === "hero");
  let at = hero === undefined ? last : (turnAt(hero, nowMs)?.end ?? last);
  while (hero !== undefined && at < last) at = turnAt(hero, at)?.end ?? last;
  const holds: Holds = {};
  for (const { r, turn } of ends) if (turn !== null && turn.end < at) holds[r.id] = heldOf(r, turn.index); // prettier-ignore
  return { at, holds };
}

const viewHash = (w: WidgetView): string =>
  createHash("sha1").update(JSON.stringify(w.view)).digest("base64url").slice(0, 16);
const sameKind = (w: WidgetView | undefined, h: Pick<Held, "widget" | "template" | "embed">) =>
  w !== undefined && w.widget === h.widget && w.template === h.template && w.embed === h.embed;
/** The widgets that play of the held one's kind, in list order. */
const kindIn = (r: RegionView, h: Pick<Held, "widget" | "template" | "embed">): number[] =>
  r.order.filter((i) => sameKind(r.widgets[i], h)).sort((a, b) => a - b);

function heldOf(r: RegionView, index: number): Held {
  const w = r.widgets[index] as WidgetView;
  const kind = { widget: w.widget, template: w.template, embed: w.embed };
  return { ...kind, view: viewHash(w), nth: Math.max(0, kindIn(r, kind).indexOf(index)) };
}

/**
 * The held widget in the list built now: the same content, else the same place among its type
 * (its data renewed); null when it no longer plays, and the box then plays on undisturbed.
 */
export function heldAt(r: RegionView, held: Held | undefined): number | null {
  if (held === undefined) return null;
  const kind = kindIn(r, held);
  const same = (i: number | undefined) => i !== undefined && viewHash(r.widgets[i] as WidgetView) === held.view; // prettier-ignore
  const place = kind[held.nth];
  return same(place) ? (place as number) : (kind.find(same) ?? place ?? null);
}

/** Each held box plays only its widget until `until`: a one-widget turn the player already draws. */
export function applyHolds(
  regions: RegionView[],
  holds: Holds,
  nowMs: number,
  until: number,
): RegionView[] {
  if (nowMs >= until) return regions;
  return regions.map((r) => {
    const index = heldAt(r, holds[r.id]);
    return index === null ? r : { ...r, order: [index] };
  });
}
