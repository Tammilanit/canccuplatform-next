/**
 * Sparse lists grow into their box (#980): a box of games or voice rooms with few rows drew them
 * at a full list's size at its top, over an empty foot (the PO's live screen: one game in a
 * 1280 × 450 box). After the rows' fit (rows-fit.ts) has folded nothing and shrunk nothing, the
 * list's unit (`--canccu-rows-scale`, games.css) steps up to the largest size at which every row
 * still fits the box and every name stays whole on its line; games.css spreads the rows over the
 * box's height and draws a lone row as a card.
 */
import { overflows } from "./rows-fit.js";

const LISTS = ".canccu-widget--now_playing, .canccu-widget--top_games, .canccu-widget--voice_rooms";
/** The list's unit at most three times a full list's: one row's count then reads as a stat. */
const SCALES = [3, 2.6, 2.2, 1.9, 1.8, 1.6, 1.4, 1.2];

/**
 * A name cut at its end or broken over more lines than it may take: a grown row says all of it,
 * on one line, or on two for two top games or two voice rooms (sparse-lists.css).
 */
function cut(box: HTMLElement, lines: number): boolean {
  for (const name of box.querySelectorAll<HTMLElement>(".canccu-widget__name")) {
    if (name.getClientRects().length === 0) continue;
    if (name.scrollWidth > name.clientWidth + 1) return true;
    // A card's name (sparse-lists.css) is as wide as its text, so it runs past its row instead.
    const row = name.closest(".canccu-widget__row")?.getBoundingClientRect();
    const own = name.getBoundingClientRect();
    if (row !== undefined && (own.left < row.left - 1 || own.right > row.right + 1)) return true;
    const text = name.ownerDocument.createRange();
    text.selectNodeContents(name);
    const tops = new Set([...text.getClientRects()].map((r) => Math.round(r.top)));
    if (tops.size > lines) return true;
  }
  return false;
}

export function growRows(root: ParentNode): void {
  for (const box of root.querySelectorAll<HTMLElement>(LISTS)) {
    if (box.clientHeight === 0) continue;
    const rows = box.querySelectorAll(".canccu-widget__row").length;
    const key = `${String(box.clientWidth)}x${String(box.clientHeight)}:${String(rows)}`;
    if (box.dataset.rowsGrow === key) continue;
    // A list the fit folded or drew closer is full: it has no room to grow into.
    const full =
      box.querySelector(".canccu-widget__row--off") !== null ||
      box.dataset.rowsTight !== undefined ||
      (box.style.getPropertyValue("--canccu-rows-scale") !== "" &&
        box.dataset.rowsGrown === undefined);
    if (!full) {
      box.style.removeProperty("--canccu-rows-scale");
      delete box.dataset.rowsGrown;
      // Two top games or two rooms: a name beside its rank, or on half the box, may take two lines.
      const pair = box.matches(".canccu-widget--top_games") ? rows <= 2 : rows === 2;
      const lines = pair && !box.matches(".canccu-widget--now_playing") ? 2 : 1;
      const fits = () => !overflows(box) && !cut(box, lines);
      if (fits()) {
        for (const scale of SCALES) {
          box.style.setProperty("--canccu-rows-scale", String(scale));
          if (fits()) {
            box.dataset.rowsGrown = "";
            break;
          }
          box.style.removeProperty("--canccu-rows-scale");
        }
      }
    }
    box.dataset.rowsGrow = key;
  }
}
