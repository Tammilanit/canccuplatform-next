/**
 * Each pool box's share of the zone's live pool (contracts/screen.md, The pool, Shares; #977):
 * every live pool widget goes to one box only, so no two boxes of a screen ever show the same
 * widget, fades included. The player used to dedupe the boxes per second, mid-turn, over one
 * shared pool, which swapped boxes far too often and put one widget in two or three boxes during
 * fades. Decided here, once per compose, so every screen of a zone agrees.
 *
 * A draft: first each box takes one of its own picks (the hero last, as its own picks are the
 * Director's broad list), then the boxes take turns, the one with the fewest first (ties: the
 * hero, the larger, the layout's order), each the widget it suits best, until none is left. A box
 * left with no share has nothing to show: it waits and gives its room away (build.ts).
 */
import type { Area } from "./layouts.js";
import { POOL } from "./pool.js";

/** A pool box as the draft sees it. */
export interface ShareBox {
  id: string;
  hero: boolean;
  area: Area;
  /** Its own picks: the widget types its layout lists for it. */
  home: readonly string[];
  /** The live pool widgets that fit it, by type, with their kind. */
  live: readonly { type: string; kind: string }[];
}

interface Drafting {
  box: ShareBox;
  fits: ReadonlySet<string>;
  taken: { type: string; kind: string }[];
}

const rankOf = (type: string): number => POOL.findIndex((p) => p.widget === type);

/**
 * The share of each box, by id: the widget types it plays. A type counts once however many
 * entries it has (tonight's highlight and the next item's countdown are one), as a screen shows
 * one countdown at a time.
 */
export function poolShares(
  boxes: readonly ShareBox[],
  grid?: { columns: number; rows: number },
): Map<string, Set<string>> {
  const size = (b: ShareBox) => b.area.columns * b.area.rows;
  const drafting: Drafting[] = boxes
    .map((box, place) => ({ box, place }))
    .sort(
      (a, b) =>
        Number(b.box.hero) - Number(a.box.hero) || size(b.box) - size(a.box) || a.place - b.place,
    )
    .map(({ box }) => ({ box, fits: new Set(box.live.map((l) => l.type)), taken: [] }));
  const left = new Map<string, string>();
  for (const b of boxes) for (const l of b.live) left.set(l.type, l.kind);
  const take = (d: Drafting, picked: string) => {
    // The run of show in a box the line fits draws the coming hours as its Hours page (#1088;
    // player/src/run-of-show.ts), so no box is dealt them as a turn of their own, and such a box
    // that meets them first takes the run of show in their place (the Hero layout's hero, #1447),
    // unless its layout picks them for it, or another box's layout picks the run of show: that
    // box keeps it, and the hours with it (#1480).
    // Only where the run of show passes the player's floor for that page, a third of the grid
    // each way (waiting.ts, takesColumn); a smaller one strips it, so the hours stay in the pool.
    const roomy =
      grid === undefined ||
      (d.box.area.columns * 3 >= grid.columns && d.box.area.rows * 3 >= grid.rows);
    const hours = roomy && d.fits.has("agenda_now") && d.fits.has("agenda_timeline");
    const swap =
      hours &&
      left.has("agenda_now") &&
      !d.box.home.includes("agenda_timeline") &&
      !homeElsewhere(d, "agenda_now");
    const type = picked === "agenda_timeline" && swap ? "agenda_now" : picked;
    d.taken.push({ type, kind: left.get(type) ?? "" });
    left.delete(type);
    if (type === "agenda_now" && hours) {
      left.delete("agenda_timeline");
      // A box that took the hours earlier in the round (the hero prefers a type no other box
      // calls its own) gives them back, unless its own picks name them (#1472, #1480).
      for (const o of drafting) {
        if (o === d || o.box.home.includes("agenda_timeline")) continue;
        o.taken = o.taken.filter((t) => t.type !== "agenda_timeline");
      }
    }
  };
  const open = (d: Drafting) => [...left.keys()].filter((t) => d.fits.has(t));
  const homeElsewhere = (d: Drafting, type: string) =>
    drafting.some((o) => o !== d && o.box.home.includes(type) && o.fits.has(type));
  const reach = (type: string) => drafting.filter((o) => o.fits.has(type)).length;

  // Own picks first, one each; the hero's own list is the broad one, so it picks last.
  for (const d of [...drafting.filter((x) => !x.box.hero), ...drafting.filter((x) => x.box.hero)]) {
    // In the order its layout lists them: the Pulse rail's run of show before its countdown.
    const own = d.box.home.find((t) => left.has(t) && d.fits.has(t));
    if (own !== undefined) take(d, own);
  }
  // Then turn by turn: of the boxes something still fits, the one with the fewest goes first.
  for (;;) {
    const waiting = drafting.filter((d) => open(d).length > 0);
    if (waiting.length === 0) break;
    const fewest = Math.min(...waiting.map((d) => d.taken.length));
    for (const d of waiting.filter((x) => x.taken.length === fewest)) {
      const had = new Set(d.taken.map((t) => t.kind));
      // Its own pick; then none another box calls its own; the scarcest (a widget few boxes
      // fit, as the slideshow fits the hero alone); a kind it lacks; the catalogue's order.
      const best = open(d).sort(
        (a, b) =>
          Number(d.box.home.includes(b)) - Number(d.box.home.includes(a)) ||
          Number(homeElsewhere(d, a)) - Number(homeElsewhere(d, b)) ||
          reach(a) - reach(b) ||
          Number(had.has(left.get(a) ?? "")) - Number(had.has(left.get(b) ?? "")) ||
          rankOf(a) - rankOf(b),
      )[0];
      if (best !== undefined) take(d, best);
    }
  }
  return new Map(drafting.map((d) => [d.box.id, new Set(d.taken.map((t) => t.type))]));
}
