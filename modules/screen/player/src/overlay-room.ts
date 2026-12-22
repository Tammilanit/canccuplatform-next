/**
 * An overlay claim takes its own room (#983; contracts/screen.md, What a claimed region shows:
 * `overlay` takes a row of its own). The bar lay over the boxes' feet, over the coming hours' axis
 * and the QR's caption, so while it shows the grid's last row grows to the bar's height
 * (`--lanstage-overlay-band`, screen.css) and the other rows shrink to give it room: the bar fills
 * that row, a box reaching into it ends above it, and what lies wholly in it (the ticker, Hero's
 * run of show) waits under the bar. The composed state keeps its areas; this is the drawing.
 */
import { claimOf, claimShown } from "./claims.js";
import { measureEpoch } from "./fit.js";
import type { Area, Region, ScreenState } from "./state.js";

type Placed = Pick<Region, "id" | "role" | "area">;

/** An overlay claim on the screen now: one waiting under a takeover it ranks below is not. */
export function barShown(state: ScreenState, now: number, takeover: boolean): boolean {
  const bar = claimOf(state.regions.find((r) => r.role === "overlay")?.claim);
  return bar !== null && (!bar.hidden || !takeover) && claimShown(bar, now) !== null;
}

export interface OverlayRoom {
  /** Each region's area while the bar shows. */
  areas: Map<string, Area>;
  /** The regions lying wholly in the bar's row: hidden under it. */
  covered: Set<string>;
}

/**
 * The fewest rows a grid has for the bar to take a row of its own: a row is then no taller than
 * the band (14 % of the short side, overlay.css), so what lies wholly in it is a thin strip, the
 * ticker. A coarser grid (one row, 4x3) has a last row taller than the band: giving it to the bar
 * would blank a whole box, so the bar keeps the old drawing, at the foot over the boxes.
 */
export const BAR_ROOM_MIN_ROWS = 8;

export function overlayRoom(regions: readonly Placed[], rows: number): OverlayRoom | null {
  if (rows < BAR_ROOM_MIN_ROWS) return null;
  const areas = new Map<string, Area>();
  const covered = new Set<string>();
  for (const { id, role, area: a } of regions) {
    const end = a.row + a.rows - 1;
    if (role === "overlay") areas.set(id, { ...a, row: rows, rows: 1 });
    else if (a.row >= rows) {
      areas.set(id, a);
      covered.add(id);
    } else areas.set(id, end >= rows ? { ...a, rows: rows - a.row } : a);
  }
  return { areas, covered };
}

const gridArea = (a: Area): string =>
  `${String(a.row)} / ${String(a.column)} / span ${String(a.rows)} / span ${String(a.columns)}`;

const rowsOf = (n: number, band: boolean): string =>
  band
    ? `repeat(${String(n - 1)}, minmax(0, 1fr)) var(--lanstage-overlay-band)`
    : `repeat(${String(n)}, minmax(0, 1fr))`;

/**
 * Draws each region in its cells: the composed state's, the overlay's room while it shows, or a
 * list's merged column (`merged`, box-merge.ts).
 */
export function placeRegions(
  root: HTMLElement,
  drawn: Iterable<{ el: HTMLElement; state: Placed }>,
  rows: number,
  bar: boolean,
  merged: ReadonlyMap<string, Area> = new Map(),
): void {
  const list = [...drawn];
  const room = bar
    ? overlayRoom(
        list.map((d) => d.state),
        rows,
      )
    : null;
  const template = rowsOf(rows, room !== null);
  root.toggleAttribute("data-bar-room", room !== null);
  if (root.style.getPropertyValue("grid-template-rows") !== template)
    root.style.setProperty("grid-template-rows", template);
  for (const { el, state } of list) {
    const a = room?.areas.get(state.id) ?? merged.get(state.id) ?? state.area;
    const area = gridArea(a);
    if (el.style.getPropertyValue("grid-area") !== area) el.style.setProperty("grid-area", area);
    el.toggleAttribute("data-under-bar", room?.covered.has(state.id) === true);
    // The edges a full-screen card stops short of (overlay.css): a kept ticker's, or the bar's.
    const full = state.role === "full";
    el.toggleAttribute("data-short-top", full && a.row > 1);
    el.toggleAttribute("data-short-bottom", full && a.row + a.rows - 1 < rows);
  }
}

/**
 * Grows the band's row to fit what the bar holds (a call with two named teams is a third line),
 * never past the layout's own room; the floor is overlay.css'. Call after the regions are drawn.
 * The row only grows while a claim shows and falls back to the floor when it ends; a new text or
 * size in the bar measures again from the floor, so a shorter call after a tall one shrinks it.
 */
export function fitBand(root: HTMLElement): void {
  const bar = root.hasAttribute("data-bar-room")
    ? root.querySelector<HTMLElement>(".lanstage-region--_overlay > .lanstage-widget")
    : null;
  if (bar === null) {
    root.style.removeProperty("--lanstage-overlay-grow");
    delete root.dataset.bandFit;
    return;
  }
  // Measured once per text, screen size and fonts: the fits run every tick. A band grown while a
  // fallback font was wider shrinks once the web font is in (#1331).
  const key = `${String(root.clientWidth)}x${String(root.clientHeight)}:${measureEpoch()}:${bar.textContent}`; // prettier-ignore
  if (root.dataset.bandFit !== key) {
    root.style.removeProperty("--lanstage-overlay-grow");
    root.dataset.bandFit = key;
  }
  // The border sits outside the scrollable height but inside the row.
  const need = bar.scrollHeight + bar.offsetHeight - bar.clientHeight;
  if (bar.scrollHeight > bar.clientHeight + 1)
    root.style.setProperty("--lanstage-overlay-grow", `${String(need)}px`);
}
