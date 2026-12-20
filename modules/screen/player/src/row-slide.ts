/**
 * Rows slide past each other on a re-order (#1183; widgets.md: "rows slide on a rank change"; the
 * race to the final, r2-notes.md:99): a redraw in place (slots.ts, refillSlot) notes where each
 * named row of a list stood, and once the tick's fits have laid the new order out, each row that
 * moved starts where its name stood and slides to its own place. None at the `none` motion level,
 * where the rows simply stand in the new order.
 */
import type { Level } from "./motion.js";

/** The lists whose rows slide: a row and what names it (the list's key for a row). */
const LISTS: [row: string, name: string][] = [
  [".lanstage-widget__tw-race-row", ".lanstage-widget__tw-bar-name"],
  // Every list of named rows: Top games, Voice rooms, Playing now (clips 05 and 06).
  [".lanstage-widget__row", ".lanstage-widget__name"],
];
const ROWS = LISTS.map(([row]) => row).join(", ");
const SLIDE_MS = 700;
const EASE = "cubic-bezier(0.2, 0.8, 0.2, 1)";

/** The rows' places before a redraw, per box, until the tick's slide reads them. */
const before = new WeakMap<Element, Map<string, { x: number; y: number }>>();

function nameOf(row: Element): string | null {
  const sel = LISTS.find(([r]) => row.matches(r))?.[1];
  const name = sel === undefined ? null : row.querySelector(sel)?.textContent.trim();
  return name === undefined || name === "" ? null : name;
}

/** Where `row` stands in `box`, in the box's own pixels (a screen's scale aside). */
function placeOf(row: Element, box: Element, scale: number): { x: number; y: number } {
  const r = row.getBoundingClientRect();
  const b = box.getBoundingClientRect();
  return { x: (r.left - b.left) / scale, y: (r.top - b.top) / scale };
}

const scaleOf = (box: HTMLElement): number =>
  box.offsetWidth === 0 ? 1 : box.getBoundingClientRect().width / box.offsetWidth || 1;

/** Notes each named row's place in `box`, before a redraw in place takes its rows away. */
export function noteRows(box: HTMLElement): void {
  const rows = box.querySelectorAll(ROWS);
  if (rows.length === 0) return;
  const scale = scaleOf(box);
  const places = new Map<string, { x: number; y: number }>();
  for (const row of rows) {
    const name = nameOf(row);
    // A row not shown (a page off) has no place to slide from.
    if (name !== null && row.getClientRects().length > 0) places.set(name, placeOf(row, box, scale)); // prettier-ignore
  }
  if (places.size > 0) before.set(box, places);
}

/** After the fits: each noted row that moved slides from its old place to its new one. */
export function slideMoved(root: ParentNode, level: Level): void {
  for (const box of root.querySelectorAll<HTMLElement>(".lanstage-widget")) {
    const places = before.get(box);
    if (places === undefined) continue;
    before.delete(box);
    if (level === "none") continue;
    const scale = scaleOf(box);
    for (const row of box.querySelectorAll<HTMLElement>(ROWS)) {
      const name = nameOf(row);
      const was = name === null ? undefined : places.get(name);
      if (was === undefined || row.getClientRects().length === 0) continue;
      const now = placeOf(row, box, scale);
      const [dx, dy] = [was.x - now.x, was.y - now.y];
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1) continue;
      row.animate(
        [{ transform: `translate(${String(dx)}px, ${String(dy)}px)` }, { transform: "none" }],
        { duration: SLIDE_MS, easing: EASE },
      );
    }
  }
}
