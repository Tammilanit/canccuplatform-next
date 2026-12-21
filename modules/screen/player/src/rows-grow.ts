/**
 * Sparse lists grow into their box (#980): a box of games or voice rooms with few rows drew them
 * at a full list's size at its top, over an empty foot (the PO's live screen: one game in a
 * 1280 × 450 box). After the rows' fit (rows-fit.ts) has folded nothing and drawn nothing closer,
 * one or two rows step up to the type scale's title step and a lone row's count to its number
 * step (#1030 D4, type-scale.css) while every row still fits and every name stays whole;
 * sparse-lists.css spreads the rows over the box's height and draws a lone row as a card.
 */
import { measureEpoch, scaleOf } from "./fit.js";
import { overflows } from "./rows-fit.js";

// Voice rooms fit by the cascade (fit-engine.ts, #1088).
const LISTS = ".lanstage-widget--now_playing, .lanstage-widget--top_games";
/** Up to two rows step up to the scale's title step (#1030 D4); more stay at its row step. */
const FEW = 2;

/**
 * A name cut at its end or broken over more lines than it may take, or a count past its row: a
 * grown row says all of it, on one line, or on two for two top games or two voice rooms
 * (sparse-lists.css).
 */
function cut(box: HTMLElement, lines: number): boolean {
  // One layout px as drawn: the rects below are drawn at the box's scale (fit.ts `scaleOf`).
  const px = scaleOf(box);
  for (const name of box.querySelectorAll<HTMLElement>(".lanstage-widget__name")) {
    if (name.getClientRects().length === 0) continue;
    if (name.scrollWidth > name.clientWidth + 1) return true;
    // A card's name (sparse-lists.css) is as wide as its text, so it runs past its row instead.
    const row = name.closest(".lanstage-widget__row")?.getBoundingClientRect();
    const own = name.getBoundingClientRect();
    if (row !== undefined && (own.left < row.left - px || own.right > row.right + px)) return true;
    const text = name.ownerDocument.createRange();
    text.selectNodeContents(name);
    const tops = new Set([...text.getClientRects()].map((r) => Math.round(r.top)));
    if (tops.size > lines) return true;
  }
  // A lone row's count at the number step (sparse-lists.css) is centred and as wide as its text:
  // a long count in a narrow box ran out at both sides.
  for (const meta of box.querySelectorAll<HTMLElement>(
    ".lanstage-widget__row .lanstage-widget__meta",
  )) {
    const row = meta.closest(".lanstage-widget__row")?.getBoundingClientRect();
    const own = meta.getBoundingClientRect();
    if (row === undefined || own.width === 0) continue;
    if (own.left < row.left - px || own.right > row.right + px) return true;
  }
  return false;
}

export function growRows(root: ParentNode): void {
  for (const box of root.querySelectorAll<HTMLElement>(LISTS)) {
    if (box.clientHeight === 0) continue;
    const list = [...box.querySelectorAll(".lanstage-widget__row")];
    const rows = list.length;
    // The fonts and sheets too: one that changes the names' widths, or hides a row, at the same
    // size decides again.
    const key = `${String(box.clientWidth)}x${String(box.clientHeight)}:${String(rows)}:${measureEpoch()}`;
    if (box.dataset.rowsGrow === key) continue;
    // A list the fit folded or drew closer is full: it has no room to grow into. So is one whose
    // look hides a row (the Dashboard's strip draws the first only): its line stays (#1329).
    const full =
      rows > FEW ||
      box.querySelector(".lanstage-widget__row--off") !== null ||
      box.dataset.rowsTight !== undefined ||
      list.some((r) => r.getClientRects().length === 0);
    delete box.dataset.rowsGrown;
    if (!full) {
      // Two top games or two rooms: a name beside its rank, or on half the box, may take two lines.
      const pair = box.matches(".lanstage-widget--top_games") ? rows <= 2 : rows === 2;
      const lines = pair && !box.matches(".lanstage-widget--now_playing") ? 2 : 1;
      const fits = () => !overflows(box) && !cut(box, lines);
      // One step up, never between (type-scale.css): the rows at title, a lone row's count at
      // number, kept only while every row still fits and every name stays whole.
      box.dataset.rowsGrown = "";
      if (!fits()) delete box.dataset.rowsGrown;
    }
    box.dataset.rowsGrow = key;
  }
}
