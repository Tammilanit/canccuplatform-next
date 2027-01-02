/**
 * Finals' news cards never cut (#1723: "never cut, 33 px at the least, a page per match when they
 * do not all fit, at most three pages, all inside the card's time"). The card steps its type down
 * a whole step at a time (`data-fcard-step`, finals-card-fit.css) to the meta step, the screens'
 * floor, and then its matches take pages (`data-fcard-per` matches a page, one at the least), each
 * list of matches on its own, turning on the server's clock so every screen of a zone shows the
 * same page. A round has three matches at most, so there are three pages at most, and a page
 * holds PAGE_MS: all of them show many times inside the shortest card (90 s). Last, for the
 * smaller main boxes (Busy's and Six boxes' hero), the players' names and the notes go
 * (`data-fcard-bare`): the teams stay. While the matches take pages, the head says which page
 * ("1 / 2", `data-page` and `data-pages` on its page mark), so nobody looks for a missing team.
 */
import { pageAt } from "./fit-cascade.js";
import { measureEpoch } from "./fit.js";

// The champions' whole screen too (#1724): its steps alone, it has no matches to page.
const CARDS =
  '.lanstage-region:not([data-role="header"], [data-role="ticker"]) > :is(.lanstage-widget--finals_card, .lanstage-widget--finals_champion)';
const MATCH = ".lanstage-widget__finals-card-match";
const AWAY = "data-page-away";
const BARE = "data-fcard-bare";
const PAGE_MS = 10_000;
const STEPS = [0, 1, 2, 3];
/** The italic's last line may lean a few pixels into the foot padding: drawn, not cut. */
const SLACK = 4;

function over(box: HTMLElement, inner: HTMLElement): boolean {
  if (inner.scrollHeight > inner.clientHeight + SLACK || box.scrollHeight > box.clientHeight + 1) return true; // prettier-ignore
  for (const el of inner.querySelectorAll<HTMLElement>("p, li, span")) {
    if (el.offsetWidth === 0 || getComputedStyle(el).display === "inline") continue;
    if (el.scrollWidth > el.clientWidth + 1) return true;
  }
  return false;
}

/**
 * The card's drawn lists of matches (the drawn round, the next round, the results), each paged
 * alone; a list the bare step hides counts no pages.
 */
function lists(inner: HTMLElement): HTMLElement[][] {
  const by = new Map<Element, HTMLElement[]>();
  for (const m of inner.querySelectorAll<HTMLElement>(MATCH)) {
    const parent = m.parentElement as Element;
    if (parent.getClientRects().length > 0) by.set(parent, [...(by.get(parent) ?? []), m]);
  }
  return [...by.values()];
}

function showPage(groups: HTMLElement[][], per: number, page: number): void {
  for (const g of groups) {
    const pages = Math.ceil(g.length / per);
    g.forEach((m, i) => m.toggleAttribute(AWAY, Math.floor(i / per) !== page % Math.max(1, pages)));
  }
}

function fits(box: HTMLElement, inner: HTMLElement, groups: HTMLElement[][], per: number): boolean {
  const pages = pagesOf(groups, per);
  for (let page = 0; page < pages; page += 1) {
    showPage(groups, per, page);
    if (over(box, inner)) return false;
  }
  return true;
}

interface Try {
  step: number;
  per: number;
  bare: boolean;
}

function apply(box: HTMLElement, t: Try): void {
  box.setAttribute("data-fcard-step", String(t.step));
  box.setAttribute("data-fcard-per", String(t.per));
  box.toggleAttribute(BARE, t.bare);
}

/** The first try that fits: each step down with every match shown, then a page per match, then bare. */
function plan(box: HTMLElement, inner: HTMLElement): Try {
  apply(box, { step: 0, per: 1, bare: false });
  const most = Math.max(1, ...lists(inner).map((g) => g.length));
  const tries: Try[] = [
    ...STEPS.map((step) => ({ step, per: most, bare: false })),
    ...STEPS.map((step) => ({ step, per: 1, bare: false })),
    ...STEPS.map((step) => ({ step, per: 1, bare: true })),
  ];
  for (const t of tries) {
    apply(box, t);
    const groups = lists(inner);
    // The page mark takes its room in the head on every try that pages.
    mark(inner, pagesOf(groups, t.per), 0);
    if (fits(box, inner, groups, t.per)) return t;
  }
  return tries[tries.length - 1] as Try;
}

const pagesOf = (groups: HTMLElement[][], per: number): number =>
  Math.max(1, ...groups.map((g) => Math.ceil(g.length / per)));

function mark(inner: HTMLElement, pages: number, page: number): void {
  const el = inner.querySelector<HTMLElement>(".lanstage-widget__finals-card-page");
  if (el === null) return;
  if (pages > 1) {
    el.setAttribute("data-page", String(page + 1));
    el.setAttribute("data-pages", String(pages));
  } else {
    el.removeAttribute("data-page");
    el.removeAttribute("data-pages");
  }
}

export function fitFinalsCards(root: ParentNode, now: number): void {
  for (const box of root.querySelectorAll<HTMLElement>(CARDS)) {
    const inner = box.querySelector<HTMLElement>(".lanstage-widget__finals-card");
    if (inner === null || box.clientHeight === 0) continue;
    const key = `${String(box.clientWidth)}x${String(box.clientHeight)}:${measureEpoch()}:${inner.textContent}`; // prettier-ignore
    if (box.dataset.fcardFit !== key) {
      apply(box, plan(box, inner));
      box.dataset.fcardFit = key;
    }
    const groups = lists(inner);
    const per = Number(box.getAttribute("data-fcard-per")) || 1;
    const pages = pagesOf(groups, per);
    const page = pageAt(now, PAGE_MS, pages);
    showPage(groups, per, page);
    mark(inner, pages, page);
  }
}
