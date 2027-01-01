/**
 * Finals' small box never cuts (#1730: "never cut, 33 px at the least"): its parts step down a
 * whole type step at a time (`data-finals-down`, finals.css) to meta, the screens' floor, and then
 * its matches take pages (`data-finals-per` matches a page, one at the least), each turning on the
 * server's clock as a list's pages do, so every screen of a zone shows the same page. A name too
 * long for its column wraps rather than runs out (finals.css), and the box measures that height.
 */
import { pageAt } from "./fit-cascade.js";
import { measureEpoch } from "./fit.js";
import { pageMs } from "./times.js";

const BOXES =
  '.lanstage-region:not([data-role="header"], [data-role="ticker"]) > .lanstage-widget--finals';
const MATCH = ".lanstage-widget__finals-match";
const STEP = ".lanstage-widget__finals-road-step";
const AWAY = "data-page-away";
/** A page of matches holds this long, as any paged list's (fit-engine.ts PAGE_MS). */
const PAGE_MS = 8000;
const STEPS = [0, 1, 2, 3];
const BARE = "data-finals-bare";
const LEAN = "data-finals-lean";
const ROWS = "data-finals-rows";

/**
 * A try: the type step down, bare bars, the matches a page, the through line given way, and the
 * matches stacked as rows (a tall box) rather than side by side.
 */
type Try = [down: number, bare: boolean, per: number, lean: boolean, rows: boolean];

/**
 * A few pixels into the box's foot padding (2u, type-scale.css) are drawn, not cut: the last
 * line's leading of an italic face at the title step ran 2 px past the content edge.
 */
const SLACK = 4;

/** Whether anything runs out of the box, down or across (a long word in a narrow column). */
function over(box: HTMLElement, inner: HTMLElement): boolean {
  if (inner.scrollHeight > inner.clientHeight + SLACK || box.scrollHeight > box.clientHeight + 1) return true; // prettier-ignore
  for (const el of inner.querySelectorAll<HTMLElement>("p, li, span")) {
    // An inline span has no client box of its own: its block is measured. A road step's name may
    // run over its bare neighbours' columns (finals.css): it is measured against the road below.
    if (el.offsetWidth === 0 || getComputedStyle(el).display === "inline" || el.matches(STEP)) continue; // prettier-ignore
    if (el.scrollWidth > el.clientWidth + 1) return true;
  }
  const road = inner.querySelector(".lanstage-widget__finals-road")?.getBoundingClientRect();
  return [...inner.querySelectorAll(`${STEP} > *`)].some((n) => {
    const r = n.getBoundingClientRect();
    return (
      road !== undefined && r.width > 0 && (r.left < road.left - 1 || r.right > road.right + 1)
    );
  });
}

function showPage(matches: HTMLElement[], per: number, page: number): void {
  matches.forEach((m, i) => m.toggleAttribute(AWAY, Math.floor(i / per) !== page));
}

/** Whether every page of `per` matches fits at the box's present step. */
function everyPage(
  box: HTMLElement,
  inner: HTMLElement,
  matches: HTMLElement[],
  per: number,
): boolean {
  // prettier-ignore
  for (let page = 0; page * per < Math.max(1, matches.length); page += 1) {
    showPage(matches, per, page);
    if (over(box, inner)) return false;
  }
  return true;
}

function mark(box: HTMLElement, [down, bare, , lean, rows]: Try): void {
  box.setAttribute("data-finals-down", String(down));
  box.toggleAttribute(BARE, bare);
  box.toggleAttribute(LEAN, lean);
  box.toggleAttribute(ROWS, rows);
}

/**
 * The first try that fits, the last if none does: each step with the road's names, then without
 * them, side by side, then stacked; then fewer matches a page at the floor, then the through line
 * given way.
 */
function plan(box: HTMLElement, inner: HTMLElement, matches: HTMLElement[]): Try {
  const all = Math.max(1, matches.length);
  const pages = Array.from({ length: all - 1 }, (_, i) => all - 1 - i);
  const tries: Try[] = [
    ...STEPS.flatMap((down) =>
      [false, true].flatMap((rows): Try[] => [
        [down, false, all, false, rows],
        [down, true, all, false, rows],
      ]),
    ),
    ...pages.flatMap((per): Try[] => [
      [3, true, per, false, false],
      [3, true, per, false, true],
    ]),
    ...[all, ...pages].map((per): Try => [3, true, per, true, false]),
  ];
  for (const t of tries) {
    mark(box, t);
    if (everyPage(box, inner, matches, t[2])) return t;
  }
  return tries[tries.length - 1] ?? [3, true, 1, true, false];
}

export function fitFinals(root: ParentNode, now: number): void {
  for (const box of root.querySelectorAll<HTMLElement>(BOXES)) {
    const inner = box.querySelector<HTMLElement>(".lanstage-widget__finals");
    if (inner === null || box.clientHeight === 0) continue;
    const matches = [...inner.querySelectorAll<HTMLElement>(MATCH)];
    const key = `${String(box.clientWidth)}x${String(box.clientHeight)}:${measureEpoch()}:${inner.textContent}`; // prettier-ignore
    if (box.dataset.finalsFit !== key) {
      const t = plan(box, inner, matches);
      mark(box, t);
      box.setAttribute("data-finals-per", String(t[2]));
      box.dataset.finalsFit = key;
    }
    const per = Number(box.getAttribute("data-finals-per")) || Math.max(1, matches.length);
    showPage(matches, per, pageAt(now, pageMs(PAGE_MS), Math.ceil(matches.length / per)));
  }
}
