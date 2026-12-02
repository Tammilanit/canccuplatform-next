/**
 * Full boxes of games (#917; contracts/screen.md, Widgets: `now_playing`, `top_games`): the server
 * sends up to twelve games, and only the browser knows how many rows the box holds at the theme's
 * type. So, last row first, the rows that do not fit are folded away and their counts added to
 * "Other games", the row the server sends for what is never named; with none sent, it is added
 * here, in the default template's shape. A theme's own template is folded the same way, reading a
 * row's count from the number its `canccu-widget__meta` starts with. The run of show
 * (`agenda_now`), which the pool may give a box of any size (#923 D8), keeps its first rows the
 * same way; the rest wait for the hub, as in the rail (rail.css).
 */
const LISTS = ".canccu-widget--now_playing, .canccu-widget--top_games";
const ROW = "canccu-widget__row";
const OTHERS = "canccu-widget__row--others";
const OFF = "canccu-widget__row--off";

const countOf = (row: Element | null): number => {
  const text = row?.querySelector(".canccu-widget__meta")?.firstChild?.textContent ?? "";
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
  name.className = "canccu-widget__name";
  name.textContent = "Other games";
  const meta = doc.createElement("span");
  meta.className = "canccu-widget__meta";
  meta.append(doc.createTextNode("0"));
  if (box.classList.contains("canccu-widget--top_games")) meta.append(doc.createTextNode(" h"));
  row.append(name, meta);
  list.append(row);
  return row;
}

export function fitGameRows(root: ParentNode): void {
  for (const box of root.querySelectorAll<HTMLElement>(LISTS)) {
    // Not laid out yet: it waits for a tick on the page.
    if (box.clientHeight === 0) continue;
    const key = `${String(box.clientWidth)}x${String(box.clientHeight)}`;
    if (box.dataset.rowsFit === key) continue;
    const list = box.querySelector(".canccu-widget__body");
    if (list === null) continue;
    // A new size: back to the list as sent, then fold again.
    for (const row of list.querySelectorAll(`.${OFF}`)) row.classList.remove(OFF);
    list.querySelector<HTMLElement>(`.${OTHERS}[data-added]`)?.remove();
    const sent = list.querySelector(`.${OTHERS}`);
    const own = box.dataset.others ?? String(countOf(sent));
    box.dataset.others = own;
    const rows = [...list.querySelectorAll<HTMLElement>(`.${ROW}:not(.${OTHERS})`)];
    let folded = 0;
    let others: HTMLElement | null = null;
    const over = () => box.scrollHeight > box.clientHeight;
    // One row always stays: a list of one game says more than "Other games" alone.
    while (over() && rows.length > 1) {
      const row = rows.pop() as HTMLElement;
      row.classList.add(OFF);
      folded += countOf(row);
      others ??= othersRow(box, list);
      const text = others.querySelector(".canccu-widget__meta")?.firstChild;
      if (text) text.textContent = shown(parseFloat(own) + folded);
    }
    box.dataset.rowsFit = key;
  }
}

export function fitAgendaRows(root: ParentNode): void {
  for (const box of root.querySelectorAll<HTMLElement>(".canccu-widget--agenda_now")) {
    if (box.clientHeight === 0) continue;
    const key = `${String(box.clientWidth)}x${String(box.clientHeight)}`;
    if (box.dataset.rowsFit === key) continue;
    const rows = [...box.querySelectorAll<HTMLElement>(`.${ROW}`)];
    for (const row of rows) row.classList.remove(OFF);
    // One row always stays: the next item, even in a box too small for it, says the most.
    while (box.scrollHeight > box.clientHeight && rows.length > 1)
      (rows.pop() as HTMLElement).classList.add(OFF);
    box.dataset.rowsFit = key;
  }
}
