// The layout guard's later pages (#1204): a paged list (fit-engine.ts) shows one page at a time,
// picked by the server's clock (`pageAt`, a page every PAGE_MS), and the rows of its other pages
// are away, not measured. Checked only on the page up at the guard's moment, a name cut on page 3
// failed one run in three (#1188). So every page of each paged box is turned in by the player's own
// tick and checked as the first was.

/** fit-engine.ts PAGE_MS. */
export const PAGE_MS = 8000;

/** How far into its slot a turn lands, past the heartbeat's offset and the next tick. */
const LEAD_MS = 500;

/**
 * Before the page's own scripts: `Date.now` moved on by `lanstageGuardShift` ms, and the heartbeat's
 * `server_time` by the same ms. The heartbeat (heartbeat.ts) sets the server's clock as this clock
 * plus an offset measured against `server_time`; moved on alone, this clock was taken back at the
 * next beat (every 15 s), and a page the guard turned to went away mid-turn (CI: "page 3/3 never
 * shown"). With both moved, the offset stays the real one and the turn holds. The shift is read
 * when the beat is sent, as the heartbeat reads its own clock then. A new page load starts at 0.
 */
export function shiftableClock() {
  const real = Date.now.bind(Date);
  Date.now = () => real() + (globalThis.lanstageGuardShift ?? 0);
  const fetchReal = globalThis.fetch.bind(globalThis);
  globalThis.fetch = async (input, init) => {
    const shift = globalThis.lanstageGuardShift ?? 0;
    const answer = await fetchReal(input, init);
    const url = typeof input === "string" ? input : String(input?.url ?? input);
    if (shift === 0 || !answer.ok || !url.includes("/device/heartbeat")) return answer;
    const body = await answer.clone().json();
    const at = Date.parse(body?.server_time);
    if (Number.isNaN(at)) return answer;
    const moved = { ...body, server_time: new Date(at + shift).toISOString() };
    const headers = { "content-type": "application/json" };
    return new Response(JSON.stringify(moved), { status: answer.status, headers });
  };
}

/** The paged boxes drawn now: each one's region (a problem's `box`), its page and its pages. */
export function pagedBoxes() {
  return [...document.querySelectorAll(".lanstage-region > .lanstage-widget.lanstage-is-active[data-fit-pages]")]
    .filter((w) => Number(w.dataset.fitPages) > 1)
    .map((w) => ({
      box: [...w.parentElement.classList].find((c) => c.startsWith("lanstage-region--"))?.slice(15) ?? "",
      page: Number(w.dataset.fitPage ?? 0),
      pages: Number(w.dataset.fitPages),
    })); // prettier-ignore
}

const shownIn = async (page) => JSON.stringify(await page.evaluate(pagedBoxes));

/**
 * The stack's turn to `want` ({ page, pages } of a box): the page's clock moved to just after the
 * start of the next slot that shows that page, so the page stays up a whole PAGE_MS (less the
 * lead) for the settle and the checks, rather than turning by itself mid-check as a move of one
 * page did (it landed anywhere in its 8 s). Then waits for the player's next tick (a second at
 * most) to turn the boxes. The server's clock is this clock plus the heartbeat's offset, which on
 * the stack is a few ms: LEAD covers it.
 */
export async function shiftPage(page, want) {
  const before = await shownIn(page);
  await page.evaluate(
    ({ ms, lead, want }) => {
      const now = Date.now();
      let slot = Math.floor(now / ms) + 1;
      while (slot % want.pages !== want.page) slot++;
      globalThis.lanstageGuardShift = (globalThis.lanstageGuardShift ?? 0) + slot * ms + lead - now;
    },
    { ms: PAGE_MS, lead: LEAD_MS, want },
  );
  for (let waited = 0; waited < 3000 && (await shownIn(page)) === before; waited += 100)
    await page.waitForTimeout(100);
}

/** The page's clock back on the server's: the player's next tick shows the page of now again. */
export const unshift = (page) =>
  page.evaluate(() => {
    globalThis.lanstageGuardShift = 0;
  });

/** `p` named by the page of its box it was found on, "page 2/3", if that box is paged. */
export function onPage(p, shown) {
  const box = shown.find((b) => b.box === p.box);
  return box === undefined ? p : { ...p, detail: `page ${box.page + 1}/${box.pages}: ${p.detail}` };
}

const sameAs = (a) => (b) => a.check === b.check && a.box === b.box && a.element === b.element;

/**
 * The problems of every later page of each paged box, named by their page, beside `first`, the
 * problems the guard found on the page that was up (already named by `onPage`). `turn(page, want)`
 * shows a box's page not yet checked (`want`: { page, pages }), `settle(page)` waits until it is
 * drawn, `check(page)` runs the guard's checks. On a later page only the paged boxes' problems
 * count: the rest of the screen was checked with the first, and one a box shows on every page (its
 * heading, its padding) is named once.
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
    const [box] = left();
    const unseen = [...Array(box.pages).keys()].find((i) => !seen.get(box.box).has(i));
    await turn(page, { page: unseen, pages: box.pages });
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
