/**
 * An overlay claim takes its own room (#983; contracts/screen.md, Region roles: the claim's
 * template sets the band's place). The bar lay over the boxes' feet, over the coming hours' axis
 * and the QR's caption, so while it shows the grid's last row grows to the bar's height
 * (`--canccu-overlay-band`, screen.css) and the other rows shrink to give it room: the bar fills
 * that row, a box reaching into it ends above it, and what lies wholly in it (the ticker, Hero's
 * run of show) waits under the bar. The composed state keeps its areas; this is the drawing.
 */
import type { Area, Region } from "./state.js";

type Placed = Pick<Region, "id" | "role" | "area">;

export interface OverlayRoom {
  /** Each region's area while the bar shows. */
  areas: Map<string, Area>;
  /** The regions lying wholly in the bar's row: hidden under it. */
  covered: Set<string>;
}

export function overlayRoom(regions: readonly Placed[], rows: number): OverlayRoom {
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
    ? `repeat(${String(n - 1)}, minmax(0, 1fr)) var(--canccu-overlay-band)`
    : `repeat(${String(n)}, minmax(0, 1fr))`;

/** Draws each region in its cells: the composed state's, or the overlay's room while it shows. */
export function placeRegions(
  root: HTMLElement,
  drawn: Iterable<{ el: HTMLElement; state: Placed }>,
  rows: number,
  bar: boolean,
): void {
  const list = [...drawn];
  const room = bar
    ? overlayRoom(
        list.map((d) => d.state),
        rows,
      )
    : null;
  // canccu-grid: fixed screen — from the theme's layout (contracts/theme.schema.json)
  const template = rowsOf(rows, room !== null && rows > 1);
  if (root.style.getPropertyValue("grid-template-rows") !== template)
    root.style.setProperty("grid-template-rows", template);
  for (const { el, state } of list) {
    const a = room?.areas.get(state.id) ?? state.area;
    const area = gridArea(a);
    if (el.style.getPropertyValue("grid-area") !== area) el.style.setProperty("grid-area", area);
    el.toggleAttribute("data-under-bar", room?.covered.has(state.id) === true);
    // The edges a full-screen card stops short of (overlay.css): a kept ticker's, or the bar's.
    const full = state.role === "full";
    el.toggleAttribute("data-short-top", full && a.row > 1);
    el.toggleAttribute("data-short-bottom", full && a.row + a.rows - 1 < rows);
  }
}
