/**
 * The fit cascade's DOM driver (#1088; fit-cascade.ts decides, this measures and applies): each
 * fitted list box (fit-profiles.ts) is measured when its size, its rows, a font or the look's
 * sheets change, planned, and drawn as the plan says: its rows' step (`--lanstage-fit-step`, which
 * fit-cascade.css turns into the row type), avatars and second lines dropped (`data-fit-lean`),
 * columns (`--lanstage-fit-cols`), each row's page (`data-fit-page`) and the "+N more" line on the
 * last page. The page on screen follows the server's clock (`pageAt`), so every screen and mirror
 * of a zone turns together, and a re-plan (a late font, a theme switch) keeps the page.
 */
import { fitFinals } from "./finals-fit.js";
import { fitFinalsCards } from "./finals-card-fit.js";
import { pageAt, planCascade } from "./fit-cascade.js";
import type { CascadePlan, Measure } from "./fit-cascade.js";
import { FITTED, profileOf } from "./fit-profiles.js";
import { fitAnnouncements, fitHeads, fitTyped } from "./fit-text.js";
import { fitCorrected } from "./corrected-chip.js";
import { fitWindowLine } from "./window-line.js";
import { measureEpoch, scaleOf } from "./fit.js";
import { fitGraphAxis, fitHeatDays } from "./graph-axis.js";
import { fitMilestoneNames, fitSlamName } from "./name-steps.js";
import { fitBand } from "./overlay-room.js";
import { fitOfflineRoom } from "./header-line.js";
import { fitAgendaRows } from "./agenda-fit.js";
import { contentEnd, fitGameRows, overflows } from "./rows-fit.js";
import { growRows } from "./rows-grow.js";
import { fitTimelineAxis, fitTimelineForm } from "./timeline-fit.js";
import { fitWho } from "./who-fit.js";
import { fitArt } from "./art-fit.js";
import { turnHot } from "./hot-fit.js";
import { pageMs } from "./times.js";
import { moreRows } from "./fold-words.js";

/** A page is held 8 s (the PO's rq2), at the event's pace (times.ts). */
export const PAGE_MS = 8000;
const ROW = "lanstage-widget__row";
const MORE = `${ROW}--more`;
const OFF = `${ROW}--off`;
const AWAY = "data-fit-away";

/** The step a plan sets, and what the measures set for a moment. */
function setStep(box: HTMLElement, step: number, lean: boolean): void {
  box.style.setProperty("--lanstage-fit-step", String(step));
  box.toggleAttribute("data-fit-lean", lean);
}

/** The text's own width, not its box's (a name in a grid cell is as wide as its cell), unscaled. */
function textWidth(el: Element, scale: number): number {
  const range = el.ownerDocument.createRange();
  range.selectNodeContents(el);
  return range.getBoundingClientRect().width / scale;
}

function measureOf(
  box: HTMLElement,
  list: HTMLElement,
  rows: HTMLElement[],
  floor: number,
): Measure {
  const view = box.ownerDocument.defaultView as Window;
  // `--lanstage-u` is not a registered length; the scale's meta step is (type-scale.css): 3.4u.
  box.dataset.fitStage = "measure";
  const meta = parseFloat(view.getComputedStyle(box).getPropertyValue("--lanstage-type-meta"));
  const u = meta > 0 ? meta / 3.4 : 1;
  const k = scaleOf(box);
  const top = list.getBoundingClientRect().top;
  const sample = rows[0];
  const name = (row: HTMLElement) => row.querySelector<HTMLElement>(".lanstage-widget__name");
  // Each name's width in em of its own type, at the base step: the same at every step.
  setStep(box, 4, false);
  const ems = rows.map((row) => {
    const n = name(row);
    if (n === null) return 0;
    return textWidth(n, k) / (parseFloat(view.getComputedStyle(n).fontSize) || 1);
  });
  const seen = new Map<string, { row: number; lead: number; more: number; gap: number }>();
  const at = (step: number, lean: boolean) => {
    const key = `${String(step)}:${String(lean)}`;
    let found = seen.get(key);
    if (found === undefined) {
      setStep(box, step, lean);
      // The widest row's: each row is a grid of its own, so a two-digit rank or a longer count
      // narrows its name's cell, and a column planned on the first row cut names on later pages
      // (#1188: "27" in Arcade's face is 60 px, "1" is 18).
      let lead = 0;
      if (sample !== undefined) {
        const colGap = parseFloat(view.getComputedStyle(sample).columnGap) || 0;
        for (const row of rows) {
          const parts = [...row.children].filter(
            (c) => !c.classList.contains("lanstage-widget__name"),
          );
          const own = parts.reduce((sum, p) => sum + p.getBoundingClientRect().width / k + colGap, 0); // prettier-ignore
          lead = Math.max(lead, own);
        }
      }
      // A row and the gap after it: lean rows are drawn closer (fit-cascade.css).
      const gap = parseFloat(view.getComputedStyle(list).rowGap) || 0;
      const row = (sample?.getBoundingClientRect().height ?? 0) / k + gap;
      found = { row: Math.max(1, row), lead, more: Math.max(1, row), gap };
      seen.set(key, found);
    }
    return found;
  };
  // n rows take n - 1 gaps: the room counts one gap more, the floor's, where the arithmetic is
  // used (columns and pages are planned at the floor).
  const floorGap = at(floor, true).gap;
  return {
    width: list.clientWidth,
    height: Math.max(0, (contentEnd(box) - top) / k + floorGap),
    u,
    ems,
    gap: 2 * u,
    row: (step, lean) => at(step, lean).row,
    lead: (step, lean) => at(step, lean).lead,
    more: (step) => at(step, true).more,
    fits: (step, lean, whole) => {
      setStep(box, step, lean);
      if (overflows(box)) return false;
      return (
        !whole ||
        rows.every((row) => {
          const n = name(row);
          return n === null || textWidth(n, k) <= n.clientWidth + 1;
        })
      );
    },
    // As drawn: the box's unit can differ from the type scale's `u` the arithmetic uses.
    fitsColumns: (step, lean, columns, perColumn) => {
      box.toggleAttribute("data-fit-columns", true);
      box.style.setProperty("--lanstage-fit-cols", String(columns));
      box.style.setProperty("--lanstage-fit-rows", String(perColumn));
      setStep(box, step, lean);
      const ok =
        !overflows(box) &&
        rows.every((row) => {
          const n = name(row);
          return n === null || textWidth(n, k) <= n.clientWidth + 1;
        });
      box.removeAttribute("data-fit-columns");
      box.style.removeProperty("--lanstage-fit-cols");
      box.style.removeProperty("--lanstage-fit-rows");
      return ok;
    },
  };
}

/** Back to the list as sent: no step, no pages, no "+N more". */
function reset(box: HTMLElement, list: HTMLElement): HTMLElement[] {
  list.querySelector(`.${MORE}`)?.remove();
  const rows = [...list.querySelectorAll<HTMLElement>(`:scope > .${ROW}`)];
  for (const row of rows) {
    row.classList.remove(OFF);
    row.removeAttribute(AWAY);
    delete row.dataset.fitPage;
  }
  for (const name of list.querySelectorAll("[data-fit-clip]"))
    name.removeAttribute("data-fit-clip");
  box.removeAttribute("data-fit-columns");
  box.style.removeProperty("--lanstage-fit-cols");
  box.style.removeProperty("--lanstage-fit-rows");
  return rows;
}

function apply(box: HTMLElement, list: HTMLElement, rows: HTMLElement[], plan: CascadePlan): void {
  setStep(box, plan.step, plan.lean);
  box.dataset.fitStage = plan.stage;
  box.dataset.fitPages = String(plan.pages);
  box.dataset.fitMore = String(plan.more);
  box.toggleAttribute("data-fit-columns", plan.columns > 1);
  if (plan.columns > 1) {
    box.style.setProperty("--lanstage-fit-cols", String(plan.columns));
    box.style.setProperty("--lanstage-fit-rows", String(plan.perPage / plan.columns));
  }
  const shown = rows.length - plan.more;
  rows.forEach((row, i) => {
    if (i >= shown) row.classList.add(OFF);
    else {
      row.dataset.fitPage = String(Math.floor(i / plan.perPage));
      // The first page until the clock's turn: the overflow check below measures a full page.
      row.toggleAttribute(AWAY, row.dataset.fitPage !== "0");
    }
  });
  if (plan.more > 0) {
    const more = box.ownerDocument.createElement("li");
    more.className = `${ROW} ${MORE}`;
    more.dataset.fitPage = String(plan.pages - 1);
    more.textContent = moreRows(plan.more);
    more.toggleAttribute(AWAY, plan.pages > 1);
    list.append(more);
  }
}

/** Shows the page on screen at `now`, and marks the names still too wide at the floor. */
function turn(box: HTMLElement, list: HTMLElement, now: number): void {
  const pages = Number(box.dataset.fitPages ?? 1);
  const page = String(pageAt(now, pageMs(PAGE_MS), pages));
  if (box.dataset.fitPage === page) return;
  box.dataset.fitPage = page;
  for (const row of list.querySelectorAll<HTMLElement>(`:scope > .${ROW}[data-fit-page]`))
    row.toggleAttribute(AWAY, row.dataset.fitPage !== page);
  const k = scaleOf(box);
  for (const name of list.querySelectorAll<HTMLElement>(".lanstage-widget__name"))
    name.toggleAttribute("data-fit-clip", textWidth(name, k) > name.clientWidth + 1);
  renderDots(box, pages, Number(page));
}

/** The page dots, at the box's foot (the lead's frame: dots, the current one lit). */
function renderDots(box: HTMLElement, pages: number, page: number): void {
  let dots = box.querySelector<HTMLElement>(":scope > .lanstage-fit-dots");
  if (pages <= 1) {
    dots?.remove();
    return;
  }
  if (dots === null) {
    dots = box.ownerDocument.createElement("div");
    dots.className = "lanstage-fit-dots";
    dots.setAttribute("aria-hidden", "true");
    box.append(dots);
  }
  while (dots.children.length < pages) dots.append(box.ownerDocument.createElement("span"));
  while (dots.children.length > pages) dots.lastElementChild?.remove();
  [...dots.children].forEach((d, i) => d.toggleAttribute("data-on", i === page));
}

/** Every fitted list box under `root`, fitted for the server's time `now` (ms). */
export function fitLists(root: ParentNode, now: number): void {
  for (const box of root.querySelectorAll<HTMLElement>(FITTED)) {
    const profile = profileOf(box);
    const list = box.querySelector<HTMLElement>(
      ":scope > :is(.lanstage-widget__body, .lanstage-widget__tourney-names)",
    );
    if (profile === undefined || list === null || box.clientHeight === 0) continue;
    const count = list.querySelectorAll(`:scope > .${ROW}:not(.${MORE})`).length;
    const key = `${String(box.clientWidth)}x${String(box.clientHeight)}:${String(count)}:${measureEpoch()}`;
    if (box.dataset.fitKey !== key) {
      const rows = reset(box, list);
      const m = measureOf(box, list, rows, profile.steps[profile.steps.length - 1] ?? 3.4);
      let plan = planCascade(m, profile);
      apply(box, list, rows, plan);
      // The plan's arithmetic against the drawn rows: where a row came out taller than measured
      // (a wrapped rank, a late image), plan for a row less, at most three times.
      for (let less = 1; less <= 3 && overflows(box); less += 1) {
        reset(box, list);
        plan = planCascade(
          { ...m, height: m.height - less * m.row(plan.step, plan.lean) },
          profile,
        );
        apply(box, list, rows, plan);
      }
      box.dataset.fitKey = key;
      delete box.dataset.fitPage;
    }
    turn(box, list, now);
  }
}

/**
 * Every box under `root` fitted, for the server's time `now` (ms): the one call the player makes
 * after each draw (#1088). The order is what each fit measures: the headings first (every box's
 * heading size), the text profile (fit-text.ts) around the band's row, which an overlay's text
 * grows, the timeline's form and the graphs' hours; then the lists: Playing now's banners and Top
 * games' fold (rows-fit.ts, rows-grow.ts: grow, the floor, "+N more", no columns or pages), the
 * day's schedule, and the paged lists of the cascade.
 */
export function fitAll(root: HTMLElement, now: number): void {
  // The clock's room beside an offline marker first: the header's fits measure the clock's box.
  fitOfflineRoom(root.ownerDocument);
  fitHeads(root);
  // The standings' "corrected" beside its heading or under it, before the rows fit (#1495).
  fitCorrected(root);
  // Top games' window likewise, beside its heading or under it.
  fitWindowLine(root);
  fitAnnouncements(root);
  // A milestone's full screen: a long game's name steps down to two lines; the winner's name to
  // one whole line (#1585).
  fitMilestoneNames(root);
  fitSlamName(root);
  fitBand(root);
  fitTyped(root);
  fitTimelineForm(root);
  fitTimelineAxis(root);
  fitGraphAxis(root);
  fitHeatDays(root);
  fitGameRows(root);
  growRows(root);
  fitWho(root);
  // After the rows' fits: a banner's or a card's drawn width chooses its art (#1265).
  fitArt(root);
  turnHot(root, now);
  fitAgendaRows(root);
  fitLists(root, now);
  // Finals' box steps down, then pages its matches (#1730).
  fitFinals(root, now);
  // Its news cards in the main spot step down, then page their matches (#1723).
  fitFinalsCards(root, now);
}
