/**
 * Finals' small box never cuts (#1730: "never cut, 33 px at the least") and never looks empty: its
 * type steps up a whole factor at a time while everything fits (`data-finals-up`, finals.css), so
 * a roomy box is filled as the drawings are. Short of room its parts step down a whole type step
 * at a time (`data-finals-down`) to meta, the screens' floor, and then its matches take pages
 * (`data-finals-per` matches a page, one at the least), each turning on the server's clock as a
 * list's pages do, so every screen of a zone shows the same page. A name too long for its column
 * wraps rather than runs out (finals.css), and the box measures that height.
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
const UP = [4, 3, 2, 1];
const DOWN = [0, 1, 2, 3];
const BARE = "data-finals-bare";
const NOW = "data-finals-now";
const LEAN = "data-finals-lean";
const ROWS = "data-finals-rows";
const NOTELESS = "data-finals-noteless";
const MARK_AWAY = "data-finals-mark-away";
const GOLD_ONLY = "data-finals-gold-only";

/**
 * A try: the type step up or down; the road's names: every one, only the present step's, or
 * none; the matches a page; the through line shown (0), the legend in its place (1) or neither
 * (2); and the matches stacked as rows (a tall box) rather than side by side.
 */
interface Try {
  up: number;
  down: number;
  names: "all" | "now" | "bare";
  per: number;
  lean: 0 | 1 | 2;
  rows: boolean;
}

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

/**
 * Where a word has no room on its line it goes, rather than wrap and make its row or column
 * taller than the others (box-three-matches): "to play" from every heading of the round where one
 * heading's has no room beside its number, a team's mark ("Win"; the gold says it) where it
 * has none beside its name, and the legend's white part where it has none after the gold's (a
 * second line the meta step can never win back: the legend would go whole).
 */
function dropWrapped(box: HTMLElement, inner: HTMLElement): void {
  const shown = `${MATCH}:not([${AWAY}])`;
  const wrapped = [
    ...inner.querySelectorAll<HTMLElement>(`${shown} .lanstage-widget__finals-match-note`),
  ].some((n) => {
    // prettier-ignore
    const r = n.getBoundingClientRect();
    const label = n.parentElement?.getBoundingClientRect();
    return label !== undefined && r.top - label.top > r.height / 2;
  });
  if (wrapped) box.setAttribute(NOTELESS, "");
  const under = [
    ...inner.querySelectorAll<HTMLElement>(`${shown} .lanstage-widget__finals-mark`),
  ].filter((m) => {
    // prettier-ignore
    const name = m.parentElement?.querySelector(".lanstage-widget__finals-team-name");
    return name != null && m.getBoundingClientRect().top >= name.getBoundingClientRect().bottom - 1;
  });
  for (const m of under) m.parentElement?.setAttribute(MARK_AWAY, "");
  const gold = inner.querySelector(".lanstage-widget__finals-legend-gold")?.getBoundingClientRect();
  const white = inner
    .querySelector(".lanstage-widget__finals-legend-white")
    ?.getBoundingClientRect();
  if (gold !== undefined && white !== undefined && gold.height > 0 && white.bottom > gold.bottom + gold.height / 2) box.setAttribute(GOLD_ONLY, ""); // prettier-ignore
}

/** Whether every page of `per` matches fits at the box's present step. */
function everyPage(
  box: HTMLElement,
  inner: HTMLElement,
  matches: HTMLElement[],
  per: number,
): boolean {
  box.removeAttribute(NOTELESS);
  box.removeAttribute(GOLD_ONLY);
  for (const t of inner.querySelectorAll(`[${MARK_AWAY}]`)) t.removeAttribute(MARK_AWAY);
  // prettier-ignore
  for (let page = 0; page * per < Math.max(1, matches.length); page += 1) {
    showPage(matches, per, page);
    dropWrapped(box, inner);
    if (over(box, inner)) return false;
  }
  return true;
}

function mark(box: HTMLElement, t: Try): void {
  if (t.up > 0) box.setAttribute("data-finals-up", String(t.up));
  else box.removeAttribute("data-finals-up");
  box.setAttribute("data-finals-down", String(t.down));
  box.toggleAttribute(BARE, t.names === "bare");
  box.toggleAttribute(NOW, t.names === "now");
  if (t.lean > 0) box.setAttribute(LEAN, String(t.lean));
  else box.removeAttribute(LEAN);
  box.toggleAttribute(ROWS, t.rows);
}

/**
 * The tries, best first: each step up with the through line, biggest first; then each step down,
 * with the through line and then with the legend in its place; then fewer matches a page at the
 * floor; then neither line. At each step the road's names go before the matches stack. Tries the
 * box would draw alike are left out (a road of more than five steps names only its present one).
 */
function tries(inner: HTMLElement, matches: HTMLElement[]): Try[] {
  const all = Math.max(1, matches.length);
  const pages = Array.from({ length: all - 1 }, (_, i) => all - 1 - i);
  const steps = [...inner.querySelectorAll(STEP)];
  const everyNamed = steps.every((s) => s.querySelector(".lanstage-widget__finals-road-name") !== null); // prettier-ignore
  const names: Try["names"][] = steps.length === 0 ? ["bare"] : everyNamed ? ["all", "now", "bare"] : ["all", "bare"]; // prettier-ignore
  const through = inner.querySelector(".lanstage-widget__finals-through") !== null;
  const stacks = all > 1 ? [false, true] : [false];
  const at = (up: number, down: number, lean: Try["lean"]): Try[] =>
    names.flatMap((n) => stacks.map((rows) => ({ up, down, names: n, per: all, lean, rows })));
  const last: Try = { up: 0, down: 3, names: "bare", per: 1, lean: 2, rows: false };
  return [
    ...UP.flatMap((up) => at(up, 0, 0)),
    ...DOWN.flatMap((down) => (through ? [at(0, down, 0), at(0, down, 1)] : [at(0, down, 0)]).flat()), // prettier-ignore
    ...pages.flatMap((per) => stacks.map((rows): Try => ({ ...last, per, lean: through ? 1 : 0, rows }))), // prettier-ignore
    ...[all, ...pages].map((per): Try => ({ ...last, per })),
  ];
}

/** The first try that fits, the last if none does. */
function plan(box: HTMLElement, inner: HTMLElement, matches: HTMLElement[]): Try {
  const list = tries(inner, matches);
  for (const t of list) {
    mark(box, t);
    if (everyPage(box, inner, matches, t.per)) return t;
  }
  return list[list.length - 1] as Try;
}

export function fitFinals(root: ParentNode, now: number): void {
  for (const box of root.querySelectorAll<HTMLElement>(BOXES)) {
    const inner = box.querySelector<HTMLElement>(".lanstage-widget__finals");
    if (inner === null || box.clientHeight === 0) continue;
    const matches = [...inner.querySelectorAll<HTMLElement>(MATCH)];
    const key = `${String(box.clientWidth)}x${String(box.clientHeight)}:${measureEpoch()}:${inner.textContent}`; // prettier-ignore
    if (box.dataset.finalsFit !== key) {
      const t = plan(box, inner, matches);
      box.setAttribute("data-finals-per", String(t.per));
      box.dataset.finalsFit = key;
    }
    const per = Number(box.getAttribute("data-finals-per")) || Math.max(1, matches.length);
    showPage(matches, per, pageAt(now, pageMs(PAGE_MS), Math.ceil(matches.length / per)));
  }
}
