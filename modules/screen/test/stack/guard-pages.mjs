// The layout guard's later pages (#1204): a paged list (fit-engine.ts) shows one page at a time,
// picked by the server's clock (`pageAt`, a page every PAGE_MS), and the rows of its other pages
// are away, not measured. Checked only on the page up at the guard's moment, a name cut on page 3
// failed one run in three (#1188). So every page of each paged box is turned in by the player's own
// tick and checked as the first was.

/** fit-engine.ts PAGE_MS. */
export const PAGE_MS = 8000;

/**
 * Before the page's own scripts: `Date.now` moved on by `canccuGuardShift` ms. The heartbeat reads
 * it for the server's clock (heartbeat.ts `serverNow`), which turns the pages; the guard moves it a
 * page at a time, nothing in the player changes for it, and a new page load starts it at 0.
 */
export function shiftableClock() {
  const real = Date.now.bind(Date);
  Date.now = () => real() + (globalThis.canccuGuardShift ?? 0);
}

/** The paged boxes drawn now: each one's region (a problem's `box`), its page and its pages. */
export function pagedBoxes() {
  return [...document.querySelectorAll(".canccu-region > .canccu-widget.canccu-is-active[data-fit-pages]")]
    .filter((w) => Number(w.dataset.fitPages) > 1)
    .map((w) => ({
      box: [...w.parentElement.classList].find((c) => c.startsWith("canccu-region--"))?.slice(15) ?? "",
      page: Number(w.dataset.fitPage ?? 0),
      pages: Number(w.dataset.fitPages),
    })); // prettier-ignore
}

const shownIn = async (page) => JSON.stringify(await page.evaluate(pagedBoxes));

/**
 * The stack's turn: the page's clock a page on, until the player's next tick (a second at most)
 * has turned the boxes. A heartbeat in between sets the clock back to the server's (a page back),
 * which the run below takes as one more turn.
 */
export async function shiftPage(page) {
  const before = await shownIn(page);
  await page.evaluate((ms) => {
    globalThis.canccuGuardShift = (globalThis.canccuGuardShift ?? 0) + ms;
  }, PAGE_MS);
  for (let waited = 0; waited < 3000 && (await shownIn(page)) === before; waited += 100)
    await page.waitForTimeout(100);
}

/** The page's clock back on the server's: the player's next tick shows the page of now again. */
export const unshift = (page) =>
  page.evaluate(() => {
    globalThis.canccuGuardShift = 0;
  });

/** `p` named by the page of its box it was found on, "page 2/3", if that box is paged. */
export function onPage(p, shown) {
  const box = shown.find((b) => b.box === p.box);
  return box === undefined ? p : { ...p, detail: `page ${box.page + 1}/${box.pages}: ${p.detail}` };
}

const sameAs = (a) => (b) => a.check === b.check && a.box === b.box && a.element === b.element;

/**
 * The problems of every later page of each paged box, named by their page, beside `first`, the
 * problems the guard found on the page that was up (already named by `onPage`). `turn(page)` shows
 * each box its next page, `settle(page)` waits until it is drawn, `check(page)` runs the guard's
 * checks. On a later page only the paged boxes' problems count: the rest of the screen was checked
 * with the first, and one a box shows on every page (its heading, its padding) is named once.
 * A natural turn or a heartbeat between two checks may skip or repeat a page, so the turns go on
 * until every page was checked, within a bound; a page never shown is a problem of its own.
 */
export async function laterPageProblems(page, first, { turn, settle, check }) {
  const boxes = await page.evaluate(pagedBoxes);
  if (boxes.length === 0) return [];
  const seen = new Map(boxes.map((b) => [b.box, new Set([b.page])]));
  const left = () => boxes.filter((b) => seen.get(b.box).size < b.pages);
  const found = [...first];
  const problems = [];
  const most = Math.max(...boxes.map((b) => b.pages));
  for (let n = 0; n < 2 * most + 2 && left().length > 0; n++) {
    await turn(page);
    await settle(page);
    const shown = await page.evaluate(pagedBoxes);
    const now = await check(page);
    // Turned while checked (a page's 8 s ran out): what was checked is not known, so again.
    if (JSON.stringify(await page.evaluate(pagedBoxes)) !== JSON.stringify(shown)) continue;
    for (const box of shown) {
      const pages = seen.get(box.box);
      if (pages === undefined || pages.has(box.page)) continue;
      pages.add(box.page);
      for (const p of now.filter((q) => q.box === box.box && !found.some(sameAs(q)))) {
        found.push(p);
        problems.push(onPage(p, shown));
      }
    }
  }
  for (const box of left()) {
    const missed = [...Array(box.pages).keys()].filter((i) => !seen.get(box.box).has(i));
    const pages = missed.map((i) => `${String(i + 1)}/${String(box.pages)}`).join(", ");
    problems.push({ check: "pages", box: box.box, name: box.box, element: "the list", detail: `page ${pages} never shown to the guard` }); // prettier-ignore
  }
  return problems;
}
