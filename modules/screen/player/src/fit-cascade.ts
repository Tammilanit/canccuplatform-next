/**
 * The fit cascade (#1088; docs/design/widgets.md, Fit rules; the lead's frame
 * `r2-01-rules-b-fit-cascade`): every list box runs the same steps, in order. Grow: a short list
 * takes a larger step of the type scale, with avatars. Scale: down the scale to the floor, the
 * `meta` step (3.4u, 33 px at 1080 high, #1030), never below. Condense: columns at the floor,
 * avatars and second lines dropped, while every name still fits whole (the lead's plan-vs-build
 * check: four columns of "L…" broke the core rule). Pages: at most 3, at the widest column count
 * allowed. "+N more": past 3 pages (or at once, for a list without pages) the
 * last page gives its bottom row to the line. Text is never cut; only a name still too wide at the
 * floor ends in "…", which is why the floor step accepts any width.
 *
 * Pure numbers, so the DOM driver (fit-engine.ts) measures and this decides, and the tests run
 * without a browser. Sizes are steps of the type scale in `u`, never a size in between, so the
 * layout guard's `scale` check keeps holding.
 */

export type Stage = "grow" | "fit" | "scale" | "condense" | "pages" | "more";

/** Which steps a widget's list may take (fit-profiles.ts). */
export interface Profile {
  /** The type scale's steps the rows may take, largest first; the last is the floor. */
  steps: readonly number[];
  /** The list's own size: above it is `grow`, below it `scale`. */
  base: number;
  /** Under this step avatars and second lines drop (44 px at 1920: the band step, 4.4u). */
  leanBelow: number;
  /** Whether the list may set its rows in columns. */
  columns: boolean;
  /** Whether the list may turn pages. */
  pages: boolean;
  /**
   * Whether a short list may grow in balanced columns before it scales down: a panel of nicks
   * (the lobby's "Still missing", frame r2-03a draws 12 in two columns of six). Ranked lists keep
   * one column until the floor.
   */
  growColumns?: boolean;
}

/** What the browser measured of a box and its list. */
export interface Measure {
  /** The content area, in px. */
  width: number;
  height: number;
  /** The box's unit (`--lanstage-u`), in px. */
  u: number;
  /** Each item's name width in em of its type, measured once. */
  ems: readonly number[];
  /** The gap between columns, in px. */
  gap: number;
  /** A row's height at a step, in px. */
  row(step: number, lean: boolean): number;
  /** What a row draws before its name (an avatar, a rank) at a step, in px. */
  lead(step: number, lean: boolean): number;
  /** The "+N more" line's height at a step, in px. */
  more(step: number): number;
  /**
   * Whether every row fits the box in one pass at a step, every name whole if `whole`, as drawn: where a
   * widget sets its rows side by side (a wide box, box-wide.css) the row arithmetic cannot know.
   */
  fits?: (step: number, lean: boolean, whole: boolean) => boolean;
  /** Whether the list fits in `columns` of `perColumn` rows at a step, every name whole, as drawn. */
  fitsColumns?: (step: number, lean: boolean, columns: number, perColumn: number) => boolean;
}

export interface CascadePlan {
  stage: Stage;
  step: number;
  /** Avatars and second lines dropped. */
  lean: boolean;
  columns: number;
  /** Items a full page holds. */
  perPage: number;
  pages: number;
  /** Items the "+N more" line counts; 0 draws no line. */
  more: number;
}

/** Columns a panel grows in at most: the frames draw two (r2-03a, r2-01a), three only paged. */
const GROW_COLUMNS = 2;

/** Pages a list turns at most: a turn stays short (8 s a page). */
export const MAX_PAGES = 3;

/**
 * Items not shown when `pages` pages of `perPage` items turn and the last holds only `lastPage`
 * beside the "+N more" line.
 */
export function moreCount(items: number, perPage: number, lastPage: number, pages: number): number {
  if (items <= perPage * pages) return 0;
  return items - (perPage * (pages - 1) + lastPage);
}

/** The page on screen at the server's time: the same on every screen and mirror of a zone. */
export function pageAt(serverMs: number, holdMs: number, pages: number): number {
  if (pages <= 1) return 0;
  return Math.floor(serverMs / holdMs) % pages;
}

/**
 * The widest name a column must hold whole, in px at `step`: every name but one nick far longer
 * than all the others (twice the next), which may end in "…" (rule 7, the 32-character nick). A
 * list whose names run to many lengths keeps them all whole and pages instead.
 */
function wholeWidth(m: Measure, step: number, lean: boolean): number {
  const widths = m.ems.map((em) => em * step * m.u).sort((a, b) => b - a);
  const [widest = 0, next = 0] = widths;
  return (widest > 2 * next ? next : widest) + m.lead(step, lean);
}

export function planCascade(m: Measure, p: Profile): CascadePlan {
  const n = m.ems.length;
  const floor = p.steps[p.steps.length - 1] ?? p.base;
  const widest = Math.max(0, ...m.ems);
  const rowsAt = (step: number, lean: boolean): number =>
    Math.max(1, Math.floor(m.height / m.row(step, lean)));

  // Grow and scale: one column, the largest step at which every row fits and every name is whole
  // (at the floor a name may end in "…").
  // At the floor a name may end in "…": there only the rows must fit.
  const fits =
    m.fits ??
    ((step: number, lean: boolean, whole: boolean) =>
      n <= rowsAt(step, lean) && (!whole || widest * step * m.u + m.lead(step, lean) <= m.width));
  // A panel may take two columns at a step above the floor, every name whole and the columns
  // balanced (six and six, not nine and three).
  const balanced = (step: number, lean: boolean, stage: Stage): CascadePlan | null => {
    const name = widest * step * m.u + m.lead(step, lean);
    for (let c = 2; p.growColumns === true && step !== floor && c <= GROW_COLUMNS; c += 1) {
      if (name > (m.width - m.gap * (c - 1)) / c) return null;
      const per = Math.ceil(n / c);
      if (per > rowsAt(step, lean)) continue;
      if (m.fitsColumns !== undefined && !m.fitsColumns(step, lean, c, per)) return null;
      return { stage, step, lean, columns: c, perPage: per * c, pages: 1, more: 0 };
    }
    return null;
  };
  for (const step of p.steps) {
    const lean = step < p.leanBelow;
    const rows = rowsAt(step, lean);
    const stage: Stage = step > p.base ? "grow" : step === p.base ? "fit" : "scale";
    if (fits(step, lean, step !== floor)) {
      return { stage, step, lean, columns: 1, perPage: Math.max(rows, n), pages: 1, more: 0 };
    }
    const columned = balanced(step, lean, stage);
    if (columned !== null) return columned;
  }

  // Condense: columns at the floor while every name fits whole; past that, pages.
  const lean = floor < p.leanBelow;
  const rows = rowsAt(floor, lean);
  const name = wholeWidth(m, floor, lean);
  let columns = 1;
  for (let c = 2; p.columns; c += 1) {
    if (name > (m.width - m.gap * (c - 1)) / c) break;
    columns = c;
    if (n <= rows * c) {
      return {
        stage: "condense",
        step: floor,
        lean,
        columns: c,
        perPage: rows * c,
        pages: 1,
        more: 0,
      };
    }
  }

  const perPage = rows * columns;
  const pages = Math.ceil(n / perPage);
  if (p.pages && pages <= MAX_PAGES) {
    return { stage: "pages", step: floor, lean, columns, perPage, pages, more: 0 };
  }
  const turns = p.pages ? MAX_PAGES : 1;
  const lastRows = Math.max(0, Math.floor((m.height - m.more(floor)) / m.row(floor, lean)));
  const more = moreCount(n, perPage, lastRows * columns, turns);
  return { stage: "more", step: floor, lean, columns, perPage, pages: turns, more };
}
