/**
 * The column merge (#1088; docs/design/widgets.md, Fit rules; the lead's frame
 * `01-rules-c-box-merge`): a list the fit cascade had to condense, page or cut ("+N more") in its
 * own box takes the cells of the box stacked on it, over the same columns, while that box shows
 * nothing (no widget, an empty view, or collapsed). Never over a box with something to show, so
 * no widget disappears (the plan's Question 1, A); a waiting box's cells already go to the hero or
 * the box beside it, and the run of show's to the run of show (compose/waiting.ts). A short list
 * grows in its own box instead. The composed state keeps its areas; this is the drawing, as
 * overlay-room.ts's.
 *
 * Judged after each fit: a merge whose list or partner changed is given back and fitted in its
 * own box, then taken again only if the list still needs it, all within one tick, so a screen
 * never paints the step between.
 */
import type { Area, Region } from "./state.js";

type Placed = Pick<Region, "id" | "role" | "area" | "layer">;
export interface MergeDrawn {
  el: HTMLElement;
  state: Placed;
}

/** The cascade's stages that mean its list needs more room than its box (fit-cascade.ts). */
const LONG = new Set(["condense", "pages", "more"]);
/** Roles that keep their cells: the header, the ticker, a takeover's, the overlay's. */
const FIXED = new Set(["header", "ticker", "full", "overlay"]);
const UNDER = "data-merged-under";

interface Held {
  /** The region's own area when it merged: a new composed area ends the merge. */
  own: Area;
  partner: string;
  /** The fitted box that asked, and its fit's key after the merge (fit-engine.ts). */
  box: HTMLElement;
  key: string;
}

const same = (a: Area, b: Area): boolean =>
  a.row === b.row && a.rows === b.rows && a.column === b.column && a.columns === b.columns;

/** The cascade-fitted list a region shows now, not one on its way out. */
const fittedOf = (el: HTMLElement): HTMLElement | null =>
  el.querySelector<HTMLElement>(
    ":scope > .lanstage-widget[data-fit-stage]:not(.lanstage-slot--out)",
  );

/** A region that shows nothing: collapsed, no widget, or only an empty view. */
const showsNothing = (el: HTMLElement): boolean =>
  el.hidden !== false ||
  el.querySelector(":scope > .lanstage-widget:not(.lanstage-is-empty, .lanstage-slot--out)") ===
    null;

/**
 * The box right above, else right below `a`'s over exactly its columns, on its layer, that shows
 * nothing and is in no merge: in a three-high stack (Portrait's hero, rail and Right now) a full
 * box on one side leaves the empty one on the other (#1121).
 */
function partnerOf(
  d: MergeDrawn,
  drawn: readonly MergeDrawn[],
  busy: ReadonlySet<string>,
): MergeDrawn | undefined {
  const a = d.state.area;
  const free = drawn.filter(
    ({ el, state: o }) =>
      o.id !== d.state.id &&
      !FIXED.has(o.role ?? "") &&
      o.layer === d.state.layer &&
      o.area.column === a.column &&
      o.area.columns === a.columns &&
      !busy.has(o.id) &&
      showsNothing(el),
  );
  return (
    free.find(({ state: o }) => o.area.row + o.area.rows === a.row) ??
    free.find(({ state: o }) => a.row + a.rows === o.area.row)
  );
}

export class ColumnMerge {
  /** The merged regions' areas, which placeRegions draws in place of the composed ones. */
  readonly areas = new Map<string, Area>();
  private readonly held = new Map<string, Held>();

  /**
   * Gives back and takes cells for the regions as fitted now; `redraw` places the regions and
   * fits them again. `off` (a takeover, the bar's room) gives every merge back.
   */
  update(drawn: readonly MergeDrawn[], off: boolean, redraw: () => void): void {
    if (this.release(drawn, off)) redraw();
    if (!off && this.take(drawn)) {
      redraw();
      for (const h of this.held.values()) if (h.key === "") h.key = h.box.dataset.fitKey ?? "";
    }
  }

  private release(drawn: readonly MergeDrawn[], off: boolean): boolean {
    let changed = false;
    for (const [id, h] of this.held) {
      const d = drawn.find((x) => x.state.id === id);
      const partner = drawn.find((x) => x.state.id === h.partner);
      const kept =
        !off &&
        d !== undefined &&
        partner !== undefined &&
        same(d.state.area, h.own) &&
        fittedOf(d.el) === h.box &&
        h.box.dataset.fitKey === h.key &&
        showsNothing(partner.el);
      if (kept) continue;
      partner?.el.removeAttribute(UNDER);
      this.held.delete(id);
      this.areas.delete(id);
      changed = true;
    }
    return changed;
  }

  private take(drawn: readonly MergeDrawn[]): boolean {
    let changed = false;
    const busy = new Set([...this.held].flatMap(([id, h]) => [id, h.partner]));
    for (const d of drawn) {
      if (busy.has(d.state.id) || FIXED.has(d.state.role ?? "")) continue;
      const box = fittedOf(d.el);
      if (box === null || !LONG.has(box.dataset.fitStage ?? "")) continue;
      const partner = partnerOf(d, drawn, busy);
      if (partner === undefined) continue;
      const a = d.state.area;
      const b = partner.state.area;
      const row = Math.min(a.row, b.row);
      this.areas.set(d.state.id, { ...a, row, rows: a.rows + b.rows });
      this.held.set(d.state.id, { own: a, partner: partner.state.id, box, key: "" });
      partner.el.setAttribute(UNDER, "");
      busy.add(d.state.id).add(partner.state.id);
      changed = true;
    }
    return changed;
  }
}
