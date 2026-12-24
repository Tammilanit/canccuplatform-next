/**
 * Full boxes of games (#917; contracts/screen.md, Widgets: `now_playing`, `top_games`): the server
 * sends up to twelve games, and only the browser knows how many rows the box holds at the theme's
 * type. So, last row first, the rows that do not fit are folded away and their counts added to
 * "Other games", the row the server sends for what is never named; with none sent, it is added
 * here, in the default template's shape. A theme's own template is folded the same way, reading a
 * row's count from the number its `lanstage-widget__meta` starts with. The run of show
 * (`agenda_now`), which the pool may give a box of any size (#923 D8), keeps its first rows the
 * same way and counts the rest in "+N more" (#1088).
 */
import { measureEpoch, scaleOf } from "./fit.js";

const LISTS = ".lanstage-widget--now_playing, .lanstage-widget--top_games";
const ROW = "lanstage-widget__row";
const OTHERS = "lanstage-widget__row--others";
const OFF = "lanstage-widget__row--off";
const MORE = "lanstage-widget__row--more";
const FOLDED = "lanstage-widget__folded";
/** "Playing now" lists at least this many games before any folds (#977, the PO's). */
const MIN_PLAYING = 5;
/** The rows' unit, scaled down step by step until those games fit (games.css). */
/** The readable floor: no text under 2.5 % of the screen's short side (readability.mjs). */
const FLOOR = 0.025;

/** Whether all the text in `box` stays at or above the readable floor. */
export function readable(box: HTMLElement): boolean {
  const view = box.ownerDocument.defaultView;
  if (view === null) return true;
  const floor = FLOOR * Math.min(view.innerWidth, view.innerHeight);
  const walk = box.ownerDocument.createTreeWalker(box, 4 /* NodeFilter.SHOW_TEXT */);
  for (let n = walk.nextNode(); n !== null; n = walk.nextNode()) {
    const el = n.parentElement;
    if (el === null || (n.textContent ?? "").trim() === "") continue;
    const size = parseFloat(view.getComputedStyle(el).fontSize);
    if (size < floor) return false;
  }
  return true;
}

/**
 * Where the box's content must end, as drawn: above its padding and a spacer at its foot (the
 * Dashboard hero's room for its turn marks, dashboard.css). Those are layout sizes, so they are
 * scaled as the box is drawn (Arcade's entrance, fit.ts `scaleOf`) to compare with drawn rects.
 */
export function contentEnd(box: HTMLElement): number {
  const style = getComputedStyle(box);
  let foot = parseFloat(style.borderBottomWidth) + parseFloat(style.paddingBottom);
  const after = getComputedStyle(box, "::after");
  if (after.content !== "none" && after.position !== "absolute")
    foot += parseFloat(after.height) || 0;
  return box.getBoundingClientRect().bottom - foot * scaleOf(box);
}

/**
 * Whether the box's content runs past it: its own overflow, or a list's rows past its content
 * area. A list may shrink below its rows (`min-height: 0`, screen.css), which then run into the
 * box's padding, under the turn marks (#977), while the box itself reports no overflow; a row the
 * list stretches to its own height no longer holds its lines, so they count too. Boxes, not
 * glyphs: a big line's ink may reach a little past its own box.
 */
export function overflows(box: HTMLElement): boolean {
  if (box.scrollHeight > box.clientHeight) return true;
  const lists = [...box.children].filter((c) => c.tagName === "UL" || c.tagName === "OL");
  if (lists.length === 0) return false;
  const end = contentEnd(box);
  return lists.some((list) => {
    // A part drawn after the list holds its own room: the run of show's page footer (#1088).
    const stop = Math.min(end, footTop(list) ?? end);
    return [...list.children].some((row) =>
      [row, ...row.children].some((part) => {
        const r = part.getBoundingClientRect();
        return r.height > 0 && r.bottom > stop + 1;
      }),
    );
  });
}

/** The top of the first part laid out after `list` in the box's flow, if one is. */
function footTop(list: Element): number | undefined {
  for (let el = list.nextElementSibling; el !== null; el = el.nextElementSibling) {
    if (el.getClientRects().length === 0) continue;
    const position = getComputedStyle(el).position;
    if (position === "absolute" || position === "fixed") continue;
    return el.getBoundingClientRect().top;
  }
  return undefined;
}

const countOf = (row: Element | null): number => {
  const text = row?.querySelector(".lanstage-widget__meta")?.firstChild?.textContent ?? "";
  const n = parseFloat(text);
  return Number.isFinite(n) ? n : 0;
};

/** As the server rounds hours (top-games.ts): whole from 10 up, else one decimal. */
const shown = (n: number): string => String(n >= 10 ? Math.round(n) : Math.round(n * 10) / 10);

function othersRow(box: HTMLElement, list: Element): HTMLElement {
  const found = list.querySelector<HTMLElement>(`.${OTHERS}`);
  if (found !== null) return found;
  const doc = box.ownerDocument;
  const row = doc.createElement("li");
  row.className = `${ROW} ${OTHERS}`;
  row.dataset.added = "";
  const name = doc.createElement("strong");
  name.className = "lanstage-widget__name";
  name.textContent = "Other games";
  const meta = doc.createElement("span");
  meta.className = "lanstage-widget__meta";
  // Its keys as the renderer gives the server's own row (tree.ts), so its count rolls into that
  // row's when the server sends one (motion.ts): Top games counts hours, Playing now players.
  const hours = box.classList.contains("lanstage-widget--top_games");
  name.dataset.motionKey = "others:name";
  meta.dataset.motionKey = hours ? "others:hours" : "others:players";
  meta.append(doc.createTextNode("0"));
  if (hours) meta.append(doc.createTextNode(" h"));
  row.append(name, meta);
  list.append(row);
  return row;
}

/**
 * "+N more games · Demo Chess, Demo Puzzle … · M playing" on Playing now's folded row (#1088,
 * frame r2-10b), else as the server sent it: its name, its players and the folded games' line.
 * The line is one line that clips, so its words never change the row's height the fold measures;
 * `foldedNames` fits them once the fold has ended (#1349).
 */
function moreGames(others: HTMLElement, games: number, names: string[]): void {
  const name = others.querySelector(".lanstage-widget__name");
  if (name !== null) name.textContent = `+${String(games)} more games`;
  const meta = others.querySelector(".lanstage-widget__meta");
  const count = meta?.firstChild;
  if (count && !(count.textContent ?? "").endsWith(" playing"))
    count.textContent = `${count.textContent ?? ""} playing`;
  let folded = others.querySelector<HTMLElement>(`:scope > .${FOLDED}`);
  if (folded === null) {
    folded = others.ownerDocument.createElement("span");
    folded.className = FOLDED;
    if (meta) meta.before(folded);
    else others.append(folded);
  }
  folded.hidden = false;
  folded.textContent = names.join(", ");
}

/**
 * The folded games named, as many as the line holds whole, the rest in "…" (the games the server
 * never listed have no name to give); no line when not one name fits. Each read lays the page out:
 * tried for each game folded and each length, 90 games took thousands and held the player some
 * 20 s (#1349). So all names first, then from one name up: each line adds a name to the one before,
 * so the first that does not fit ends the search.
 */
function foldedNames(others: HTMLElement, names: string[]): void {
  const folded = others.querySelector<HTMLElement>(`:scope > .${FOLDED}`);
  if (folded === null) return;
  const line = (shown: number) =>
    names.slice(0, shown).join(", ") + (shown < names.length ? " …" : "");
  const fits = (shown: number) => {
    folded.textContent = line(shown);
    return folded.scrollWidth <= folded.clientWidth + 1;
  };
  folded.hidden = false;
  if (names.length > 0 && fits(names.length)) return;
  let shown = 0;
  while (shown + 1 < names.length && fits(shown + 1)) shown += 1;
  folded.textContent = line(shown);
  folded.hidden = shown === 0;
}

export function fitGameRows(root: ParentNode): void {
  for (const box of root.querySelectorAll<HTMLElement>(LISTS)) {
    // Not laid out yet: it waits for a tick on the page.
    if (box.clientHeight === 0) continue;
    // The fonts so far too: the folded line clips rather than overflows the box, so a late, wider
    // face would cut its names unseen (#1088 review).
    const key = `${String(box.clientWidth)}x${String(box.clientHeight)}:${measureEpoch()}`;
    // Fitted at this size, unless it overflows again (a font that loaded after the fit) where
    // the last fit did not end over already (one row in a box too small for it).
    const fitted = !overflows(box) || box.dataset.rowsOver === key;
    if (box.dataset.rowsFit === key && fitted) continue;
    const list = box.querySelector(".lanstage-widget__body");
    if (list === null) continue;
    const playing = box.classList.contains("lanstage-widget--now_playing");
    // A new size: back to the list as sent, then fold again.
    for (const row of list.querySelectorAll(`.${OFF}`)) row.classList.remove(OFF);
    list.querySelector<HTMLElement>(`.${OTHERS}[data-added]`)?.remove();
    list.querySelector(`.${FOLDED}`)?.remove();
    const sent = list.querySelector(`.${OTHERS}`);
    const own = box.dataset.others ?? String(countOf(sent));
    box.dataset.others = own;
    // The server's own row as sent: a fold at the last size renamed it.
    if (playing && sent !== null) {
      const name = sent.querySelector(".lanstage-widget__name");
      if (name !== null) name.textContent = "Other games";
      const meta = sent.querySelector(".lanstage-widget__meta")?.firstChild;
      if (meta) meta.textContent = shown(parseFloat(own));
    }
    const rows = [...list.querySelectorAll<HTMLElement>(`.${ROW}:not(.${OTHERS})`)];
    let folded = 0;
    let games = 0;
    const names: string[] = [];
    const unlisted = parseFloat(sent?.querySelector(".lanstage-widget__unlisted")?.textContent ?? "") || 0; // prettier-ignore
    let others: HTMLElement | null = null;
    const over = () => overflows(box);
    const fold = (keep: number) => {
      while (over() && rows.length > keep) {
        const row = rows.pop() as HTMLElement;
        row.classList.add(OFF);
        folded += countOf(row);
        games += 1;
        names.unshift(row.querySelector(".lanstage-widget__name")?.textContent.trim() ?? "");
        others ??= othersRow(box, list);
        const text = others.querySelector(".lanstage-widget__meta")?.firstChild;
        if (text) text.textContent = shown(parseFloat(own) + folded);
        // Playing now's last row says what it holds (#1088, frame r2-10b): "+3 more games",
        // the games the server sent in its own row among them, and the folded games' names.
        if (playing) moreGames(others, games + unlisted, names.filter(Boolean));
      }
    };
    // Grown for a size before (rows-grow.ts): at this size it is the fit's scale again.
    delete box.dataset.rowsGrown;
    delete box.dataset.rowsTight;
    // "Playing now": five banners before any folds, drawn closer if they must; past that the
    // banners fold, never shrink (#1088, frame r2-10b: five at full size and "+3 more games").
    if (playing) {
      fold(Math.min(MIN_PLAYING, rows.length));
      if (over()) box.dataset.rowsTight = "";
    }
    // One row always stays: a list of one game says more than "Other games" alone.
    fold(1);
    const more = games > 0 ? list.querySelector<HTMLElement>(`.${OTHERS}`) : null;
    if (playing && more !== null) foldedNames(more, names.filter(Boolean));
    box.dataset.rowsFit = key;
    if (over()) box.dataset.rowsOver = key;
    else delete box.dataset.rowsOver;
  }
}

/**
 * " on Saturday" when every row folded away is on the one day a heading named (run-of-show.ts,
 * `day_heading`; frame r2-10c, "+4 more on Saturday"), else nothing.
 */
function onDay(kept: HTMLElement[], hidden: number): string {
  const list = kept[0]?.parentElement;
  if (!list) return "";
  const all = [...list.querySelectorAll<HTMLElement>(`:scope > .${ROW}:not(.${MORE})`)];
  let day = "";
  const days = all.map((row) => {
    day = row.querySelector(".lanstage-widget__day")?.textContent.trim() || day;
    return day;
  });
  const folded = new Set(days.slice(all.length - hidden));
  const [only] = folded;
  return folded.size === 1 && only ? ` on ${only}` : "";
}

/** The widest empty band a box may leave down it (#980; test/stack/clear.mjs, `fillLimit`). */
const ROOM = 0.25;

/**
 * A run of show with both pages and over a quarter of its box free under its rows (the Hero
 * layout's 12 × 10 hero, which the pool deals it, #1439) draws at the type scale's agenda sizes,
 * its rows sharing the box (run-of-show-next.css), as sparse lists grow (rows-grow.ts, #980). Kept
 * only while every row still fits and no title that was whole is cut. A rail its rows fill keeps
 * frame 10b's small lines, its room is less; a rail with one row grows too.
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
  const before = new Set(cut());
  box.dataset.rowsGrown = "";
  if (overflows(box) || cut().some((name) => !before.has(name))) delete box.dataset.rowsGrown;
}

/**
 * The run of show keeps its first rows (#923 D8) and counts the rest in one "+N more" line, the
 * fit cascade's last step (#1088): nothing leaves unsaid. Fitted again when a row grows past the
 * box's foot after the fit (a late web font), which its size alone would not show. A box with room
 * to spare grows into it (growAgenda).
 */
export function fitAgendaRows(root: ParentNode): void {
  for (const box of root.querySelectorAll<HTMLElement>(".lanstage-widget--agenda_now")) {
    if (box.clientHeight === 0) continue;
    const key = `${String(box.clientWidth)}x${String(box.clientHeight)}:${measureEpoch()}`;
    // As fitGameRows: a fit that ended over the foot (one row in a box too small for it) is
    // still this size's fit, not one a late font broke, so it is not done again on every tick.
    const fitted = !overflows(box) || box.dataset.rowsOver === key;
    if (box.dataset.rowsFit === key && fitted) continue;
    const list = box.querySelector<HTMLElement>(":scope > .lanstage-widget__body");
    // Measured at the frames' sizes first: a grown box that a late font overflows folds nothing.
    delete box.dataset.rowsGrown;
    for (const line of box.querySelectorAll(`.${MORE}`)) line.remove();
    const rows = [...box.querySelectorAll<HTMLElement>(`.${ROW}`)];
    for (const row of rows) row.classList.remove(OFF);
    let more: HTMLElement | null = null;
    let count = "";
    // One row always stays: the next item, even in a box too small for it, says the most.
    for (let hidden = 1; overflows(box) && rows.length > 1; hidden += 1) {
      (rows.pop() as HTMLElement).classList.add(OFF);
      if (more === null && list !== null) {
        more = box.ownerDocument.createElement("li");
        more.className = `${ROW} ${MORE}`;
        list.append(more);
      }
      count = `+${String(hidden)} more`;
      if (more !== null) more.textContent = `${count}${onDay(rows, hidden)}`;
    }
    // One row left and still no room for the line, or a box with pages that does not draw it (a
    // rail shows a list's first two rows, rail.css; #1551): it moves into the page footer, beside
    // the page's name, which has room on its own line (run-of-show.css); a box with no footer and
    // room for one row only (Portrait's 240 px strip) shows that row alone.
    const pages = box.querySelector(":scope > .lanstage-widget__pages");
    const unseen = pages !== null && more?.getClientRects().length === 0;
    if (more !== null && (unseen || overflows(box))) {
      more.remove();
      if (pages !== null) {
        const moved = box.ownerDocument.createElement("span");
        moved.className = more.className;
        moved.textContent = more.textContent;
        pages.querySelector(":scope > .lanstage-widget__dots")?.before(moved);
        // Beside the page's name a day's count ("+11 more on Wednesday") can outgrow the rail's
        // footer (#1551); it shrinks there (run-of-show.css), and a cut count says less than the
        // count alone.
        if (moved.scrollWidth > moved.clientWidth + 1) moved.textContent = count;
      }
    }
    if (more === null) growAgenda(box, list);
    box.dataset.rowsFit = key;
    if (overflows(box)) box.dataset.rowsOver = key;
    else delete box.dataset.rowsOver;
  }
}
