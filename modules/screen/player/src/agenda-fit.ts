/**
 * The run of show's rows in any box (`agenda_now`; #923 D8, #1088): the pool may give it a box of
 * any size, so the rows the box has no room for are folded and counted in one "+N more" line, the
 * fit cascade's last step: nothing leaves unsaid. In a box with both pages the next item is the
 * card (run-of-show-next.css), and it stays. Each state is checked in
 * test/player-run-of-show-table.browser.test.ts (#1566).
 */
import { measureEpoch } from "./fit.js";
import { clampNames, overflows } from "./rows-fit.js";
import { moreOnDay, moreRows } from "./fold-words.js";

const ROW = "lanstage-widget__row";
const OFF = "lanstage-widget__row--off";
const MORE = "lanstage-widget__row--more";
const CARD = "lanstage-widget__row--card";
/**
 * A run of show that draws the next item as its card (run-of-show-next.css): one with both pages,
 * in a box of its own, not in a takeover's aside (announce.css, the nearby boxes).
 */
const CARDED =
  '.lanstage-region:not([data-role="full"], [data-role="overlay"], [data-role="backdrop"]) > .lanstage-widget--agenda_now:has(> .lanstage-widget__pages)';

/**
 * The next item: the first row still to come (`next` or `delayed`). None when only now and struck
 * rows are left (the night's last item): no row is then the card, what runs now stays its line.
 */
const nextOf = (rows: readonly HTMLElement[]): HTMLElement | undefined =>
  rows.find((r) => r.classList.contains(`${ROW}--next`) || r.classList.contains(`${ROW}--delayed`));

/**
 * The one day a heading named when every row folded away is on it (run-of-show.ts,
 * `day_heading`; frame r2-10c, "+4 more on Saturday"), else null. A row is on the day of the
 * last heading above it; one above every heading, on none.
 */
function onDay(rows: readonly HTMLElement[], folded: ReadonlySet<HTMLElement>): string | null {
  let day = "";
  const days = new Set<string>();
  for (const row of rows) {
    day = row.querySelector(".lanstage-widget__day")?.textContent.trim() || day;
    if (folded.has(row)) days.add(day);
  }
  const [only] = days;
  return days.size === 1 && only ? only : null;
}

/** The widest empty band a box may leave down it (#980; test/stack/clear.mjs, `fillLimit`). */
const ROOM = 0.25;

/**
 * The lone card's steps (#1613), largest first, each with the most lines its title may take: its
 * title and time at that step, "in …" and the delay a step under (run-of-show-next.css). The two
 * largest are the Hero layout's hero's, where a title in more than two lines would crowd the card;
 * a rail tries the smaller ones, where a long title still reads whole.
 */
const LONE: readonly (readonly [string, number])[] = [
  ["display", 2],
  ["number", 2],
  ["title", Infinity],
  ["band", Infinity],
  ["row", Infinity],
];

/** The lines `el`'s text takes as drawn. */
function linesOf(el: Element | null): number {
  if (el === null) return 0;
  const range = el.ownerDocument.createRange();
  range.selectNodeContents(el);
  return new Set([...range.getClientRects()].filter((r) => r.width > 0).map((r) => Math.round(r.top))).size; // prettier-ignore
}

/**
 * A run of show with both pages and over a quarter of its box free under its rows (the Hero
 * layout's 12 × 10 hero, which the pool deals it, #1439) draws at the type scale's agenda sizes,
 * its rows sharing the box (run-of-show-next.css), as sparse lists grow (rows-grow.ts, #980). Kept
 * only while every row still fits and no title that was whole is cut. A rail its rows fill keeps
 * frame 10b's small lines, its room is less; a rail with one row grows too. A lone card fills the
 * box instead (`data-rows-lone`), at the largest of its steps (LONE) where it fits on the same
 * terms, so a long title in a rail grows too, whole, where the grown rows' steps overflowed it
 * (#1613); with none, the grown rows as before.
 */
function growAgenda(box: HTMLElement, list: HTMLElement | null): void {
  const pages = box.querySelector(":scope > .lanstage-widget__pages");
  if (list === null || pages === null) return;
  const free = pages.getBoundingClientRect().top - list.getBoundingClientRect().bottom;
  if (free <= ROOM * box.getBoundingClientRect().height) return;
  const cut = () =>
    [...box.querySelectorAll<HTMLElement>(".lanstage-widget__name")].filter(
      (name) => name.scrollWidth > name.clientWidth + 1,
    );
  const fits = (before: ReadonlySet<HTMLElement>) =>
    !overflows(box) && !cut().some((name) => !before.has(name));
  const small = new Set(cut());
  box.dataset.rowsGrown = "";
  const lone = list.querySelector(`:scope > .${CARD}:only-child .lanstage-widget__name`);
  if (lone !== null) {
    for (const [step, most] of LONE) {
      box.dataset.rowsLone = step;
      if (fits(small) && linesOf(lone) <= most) return;
    }
    delete box.dataset.rowsLone;
  }
  if (!fits(small)) delete box.dataset.rowsGrown;
}

/**
 * Where "+N more" shows: in the list, or, with one row left and still no room for the line or in
 * a box with pages whose look does not draw it (a rail shows a list's first two rows, rail.css;
 * #1551), in the page footer beside the page's name, which has room on its own line
 * (run-of-show.css); a box with no footer and room for one row only (Portrait's 240 px strip)
 * clamps the row's name and drops its heading to keep the line, else shows that row alone.
 */
function placeMore(box: HTMLElement, more: HTMLElement, count: string): void {
  const pages = box.querySelector(":scope > .lanstage-widget__pages");
  const unseen = pages !== null && more.getClientRects().length === 0;
  if (!unseen && !overflows(box)) return;
  // With no footer to take the line, the row's name is clamped first, then the box's heading goes
  // (the rows label themselves, rail.css), so the count still shows.
  if (pages === null) {
    clampNames(box);
    if (overflows(box)) box.dataset.rowsBare = "";
  }
  if (!unseen && !overflows(box)) return;
  delete box.dataset.rowsClamp;
  delete box.dataset.rowsBare;
  more.remove();
  if (pages === null) return;
  const moved = box.ownerDocument.createElement("span");
  moved.className = more.className;
  moved.textContent = more.textContent;
  pages.querySelector(":scope > .lanstage-widget__dots")?.before(moved);
  // Beside the page's name a day's count ("+11 more on Wednesday") can outgrow the rail's footer
  // (#1551); it shrinks there (run-of-show.css), and a cut count says less than the count alone.
  if (moved.scrollWidth > moved.clientWidth + 1) moved.textContent = count;
}

/**
 * Folded first: the rows the box's look leaves out (a rail draws two, rail.css), then the rows
 * after the next item, the last first, then those before it, what runs now: a Next page whose
 * card the fit folded showed only what runs now (#1566). The next item stays, even in a box too
 * small for it; its name is then clamped (rows-fit.ts, clampNames). A box with no card folds from
 * its last row, as before. Fitted again when a row grows
 * past the box's foot after the fit (a late web font), which its size alone would not show. A box
 * with room to spare grows into it (growAgenda).
 */
export function fitAgendaRows(root: ParentNode): void {
  for (const box of root.querySelectorAll<HTMLElement>(".lanstage-widget--agenda_now")) {
    if (box.clientHeight === 0) continue;
    const list = box.querySelector<HTMLElement>(":scope > .lanstage-widget__body");
    const rows = [...(list?.querySelectorAll<HTMLElement>(`:scope > .${ROW}:not(.${MORE})`) ?? [])]; // prettier-ignore
    const next = nextOf(rows);
    // Marked at every tick: a redraw in place gives a row the data's classes (patch-tree.ts).
    const paged = box.matches(CARDED);
    for (const row of rows) row.classList.toggle(CARD, paged && row === next);
    const key = `${String(box.clientWidth)}x${String(box.clientHeight)}:${measureEpoch()}`;
    // A fit that ended over the foot (one row in a box too small for it) is still this size's
    // fit, not one a late font broke, so it is not done again on every tick.
    const fitted = !overflows(box) || box.dataset.rowsOver === key;
    if (box.dataset.rowsFit === key && fitted) continue;
    // Measured at the frames' sizes first: a grown box that a late font overflows folds nothing.
    delete box.dataset.rowsGrown;
    delete box.dataset.rowsLone;
    delete box.dataset.rowsClamp;
    delete box.dataset.rowsBare;
    for (const line of box.querySelectorAll(`.${MORE}`)) line.remove();
    for (const row of rows) row.classList.remove(OFF);
    // A box with no card keeps its first row, what runs now, as its rows label themselves.
    const at = paged && next !== undefined ? rows.indexOf(next) : 0;
    const order = [...rows.slice(at + 1).reverse(), ...rows.slice(0, at).reverse()];
    // A rail's two rows go by place (rail.css), so the next item may be among those it hides.
    const folded = new Set(rows.filter((row) => row.getClientRects().length === 0));
    const line: { more: HTMLElement | null; count: string } = { more: null, count: "" };
    const say = () => {
      if (folded.size === 0 || list === null) return;
      for (const row of folded) row.classList.add(OFF);
      if (line.more === null) {
        line.more = box.ownerDocument.createElement("li");
        line.more.className = `${ROW} ${MORE}`;
        list.append(line.more);
      }
      line.count = moreRows(folded.size);
      const day = onDay(rows, folded);
      line.more.textContent = day === null ? line.count : moreOnDay(line.count, day);
    };
    say();
    for (const row of order) {
      if (!overflows(box)) break;
      if (folded.has(row)) continue;
      folded.add(row);
      say();
    }
    if (line.more !== null) placeMore(box, line.more, line.count);
    else growAgenda(box, list);
    clampNames(box);
    box.dataset.rowsFit = key;
    if (overflows(box)) box.dataset.rowsOver = key;
    else delete box.dataset.rowsOver;
  }
}
