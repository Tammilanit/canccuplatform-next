/**
 * A long announcement fits its box (contracts/moments.md, Templates and placeholders; E17): its
 * title and body are written at the look's size and step down while the text overflows the card,
 * never below half, and claims.css holds the type at the readability floor besides. The step is
 * `--lanstage-fit`, which claims.css and hero.css multiply into the type sizes, so a theme keeps its
 * own scale. A storyboard's step at hero size (hero.css, #625) steps down the same way, also while
 * a word runs out across its box: a sting's one word at 230 px is wider than a narrow hero; and so
 * do the food box (food.css), and a countdown and a hot game in any box (box-fill.css, claims.css).
 *
 * This is the fit cascade's text profile (#1088): every box the list engine (fit-engine.ts) does
 * not fit. A box on the type scale (type-scale.css) takes the scale's whole steps down to meta,
 * its floor, with `data-lanstage-down`; `--lanstage-fit` scales only the sizes the scale does not set
 * (a sting's one word, a hero's countdown), where the scale has no steps to take.
 */
import { measureEpoch, restyled, scaleOf, textCut } from "./fit.js";
import { clearDrops, dropLines, isProgress } from "./progress-fit.js";

const STEPS = [1, 0.85, 0.72, 0.6, 0.5];
const FOOD = ".lanstage-widget--food_status";
/**
 * An announcement anywhere; a claim's step of the types hero.css draws large; the food box, whose
 * pizzeria and pickup note are the holder's own words, of any length (#775), but not as the
 * ticker's one line, which runs along the edge as the ticker's own.
 */
const FITTED = [
  ".lanstage-widget--announcement",
  ...["sting", "title_card", "countdown", "qr", "photo"].map(
    (type) => `.lanstage-widget--${type}.lanstage-is-claim`,
  ),
  `.lanstage-region:not([data-role="ticker"]) > ${FOOD}`,
  // A countdown and a hot game sized to their box (#980): a wide display font, or a box with
  // less room than its shape (the Dashboard hero's turn marks), steps them down; and Right now's
  // numbers, which since #1030 keep the type scale's steps in a portrait strip too; heats'
  // progress, which drops lines before its bar (progress-fit.ts, #1495).
  ...["countdown", "hot_game", "stats", "tournament_progress"].map(
    (type) =>
      `.lanstage-region:not([data-role="header"], [data-role="ticker"]) > .lanstage-widget--${type}`,
  ),
  // The milestone's box (#1248, r5-04): its number at the display step steps down before it is
  // cut. Full screen it has its own sizes (celebrate.css), off the type scale.
  '.lanstage-region:not([data-role="header"], [data-role="ticker"], [data-role="full"]) > .lanstage-widget--milestone',
].join(", ");

export function fitAnnouncements(root: ParentNode): void {
  for (const box of root.querySelectorAll<HTMLElement>(FITTED)) {
    // Not laid out yet (a layout before the player mounts it): it waits for a tick on the page.
    if (box.clientHeight === 0) continue;
    // Measured once per text, box size and font set; the player's tick brings a fresh measure.
    const key = `${String(box.clientWidth)}x${String(box.clientHeight)}:${measureEpoch()}:${fitText(box)}`;
    if (box.dataset.fit === key) continue;
    // An announcement in the ticker role runs one line along the edge, wider than its box.
    const across = !box.classList.contains("lanstage-widget--announcement");
    // Any other card steps down while a word runs out across its title or body: one Finnish
    // compound in a wide display face (#1606, E14). Not the Hero layout's one-row card, cut with
    // "…" (STRIP).
    const words = !across && box.closest('[data-role="ticker"]') === null && !box.matches(STRIP);
    const inBox = box.matches(IN_BOX) && !box.matches(STRIP);
    const milestone = box.matches(MILESTONE);
    const progress = isProgress(box);
    const over = () =>
      milestone
        ? milestoneOver(box)
        : box.scrollHeight > box.clientHeight ||
          (across && box.scrollWidth > box.clientWidth) ||
          (words && wordOut(box)) ||
          ((inBox || progress) && pastFoot(box)) ||
          // Right now's numbers (#1030: the large hero's display step) run past the box's foot inside
          // a list that keeps its height, which neither the box's scroll size nor its children show.
          statsPastFoot(box) ||
          statsCrowded(box);
    box.removeAttribute("data-no-details");
    // The last fit's clamps would let a larger step pass (a hidden body adds no height).
    const clamps = inBox || box.matches(FOOD);
    if (clamps) clampParts(box).forEach(clearClamp);
    // The food box's note gives way at each step before its lead and pizzeria step down.
    const food = box.matches(FOOD);
    delete box.dataset.lanstageUnder;
    if (progress) clearDrops(box);
    stepDown(box, food ? () => (clampLines(box, over), over()) : over);
    if (progress)
      dropLines(box, over, () => {
        stepDown(box, over);
      });
    // Still too tall at the last step: the card gives up its details line ("Posted just now",
    // the time left) before its words reach into its padding (#983, Portrait's hero), and fits
    // again without it.
    if (over() && !across && box.querySelector(".lanstage-widget__details") !== null) {
      box.setAttribute("data-no-details", "");
      stepDown(box, over);
    }
    // A claim in the hero still cut at the hall's floors (type-scale.css: E17's longest in the
    // Dashboard's small hero), its art already at its least: the floors give way, a step at a
    // time, before the text does (#1088: never cut). A card that fits at the floors keeps them,
    // and so does one that does not fit under them either: there its art or countdown runs past,
    // not its words (an Important with art in the Dashboard's hero, announce-levels.mjs).
    if (box.matches(HERO_CLAIM) && over()) {
      for (let under = 1; under <= UNDER && over(); under += 1)
        box.dataset.lanstageUnder = String(under);
      if (over()) delete box.dataset.lanstageUnder;
    }
    if (clamps) clampLines(box, over);
    box.dataset.fit = key;
  }
}

/**
 * What a box's fit depends on besides its size. A countdown's digits as their shape only: the tick
 * rewrites them every second (widget.ts), which fitted it again each second and could flick its
 * size between steps; a new length ("1:00:00" to "59:59") still fits it again. Right now's trend
 * arrows are drawn by class, with no text, and take room beside the numbers.
 */
function fitText(box: HTMLElement): string {
  const text = box.textContent;
  if (box.classList.contains("lanstage-widget--countdown")) return text.replace(/\d/g, "0");
  const trends = [...box.querySelectorAll(".lanstage-widget__trend")].map((t) => t.className);
  return trends.length === 0 ? text : `${text}:${trends.join(",")}`;
}

/**
 * Whether a word runs past the side of an announcement's title or body: the card's column starts
 * its parts (announce.css), so a part as wide as its longest word runs past its column instead.
 */
const wordOut = (box: HTMLElement): boolean =>
  [...box.querySelectorAll<HTMLElement>(".lanstage-widget__title, .lanstage-widget__body")].some(
    (part) => part.scrollWidth > (part.parentElement ?? part).clientWidth + 1,
  );

/** An announcement in a box of its own: the ticker runs its line beside it (compose/claims.ts). */
const IN_BOX =
  '.lanstage-region:not([data-role="hero"], [data-role="ticker"], [data-role="full"], [data-role="overlay"]) > .lanstage-widget--announcement';

/**
 * The Hero layout's one-row rail (#1587) and Ambient's short rail (#1644): no ticker runs beside
 * them, so the card is one line of its own (announce-strip.css), cut with "…" as the ticker's is,
 * never clamped to its title.
 */
const STRIP = [".lanstage-layout--hero", ".lanstage-layout--ambient"]
  .map((l) => `${l} > .lanstage-region[data-role="rail"] > .lanstage-widget--announcement`)
  .join(", ");

const MILESTONE = ".lanstage-widget--milestone";

/**
 * Whether the milestone's number runs past its own width, or its parts past the box's padding.
 * Not the box's scroll size: the party's sweep and ring burst (pops.css) keep their last frame far
 * past the box, which would step the number to meta at the next refit (#1248). Nor the head's
 * width, which no step of the number makes narrower. Layout offsets, not drawn rects: the number
 * rises in as the box arrives, and the box itself is the parts' offset parent (screen.css).
 */
function milestoneOver(box: HTMLElement): boolean {
  const s = getComputedStyle(box);
  const [left, right] = [parseFloat(s.paddingLeft), box.clientWidth - parseFloat(s.paddingRight)];
  const big = box.querySelector<HTMLElement>(".lanstage-widget__big");
  // Centred, a number with no break in it grows past the box's sides; stretched, past its own.
  if (
    big !== null &&
    (big.scrollWidth > big.clientWidth + 1 ||
      big.offsetLeft < left - 1 ||
      big.offsetLeft + big.offsetWidth > right + 1)
  )
    return true;
  const [top, foot] = [parseFloat(s.paddingTop), box.clientHeight - parseFloat(s.paddingBottom)];
  return [...box.children].some(
    (part) =>
      part instanceof HTMLElement &&
      part.offsetHeight > 0 &&
      (part.offsetTop < top - 1 || part.offsetTop + part.offsetHeight > foot + 1),
  );
}

/** Whether a stat of Right now's reaches into the box's padding at its foot. */
function statsPastFoot(box: HTMLElement): boolean {
  const stats = box.querySelectorAll<HTMLElement>(".lanstage-widget__stat");
  if (stats.length === 0) return false;
  const { foot, px } = footOf(box);
  return [...stats].some((stat) => stat.getBoundingClientRect().bottom > foot + px);
}

/**
 * Where the box's content must end, as drawn, and one layout px as drawn: its padding and border
 * are layout sizes, scaled as the box is drawn to compare with drawn rects (fit.ts `scaleOf`).
 */
function footOf(box: HTMLElement): { foot: number; px: number } {
  const s = getComputedStyle(box);
  const px = scaleOf(box);
  const pad = parseFloat(s.borderBottomWidth) + parseFloat(s.paddingBottom);
  return { foot: box.getBoundingClientRect().bottom - pad * px, px };
}

/** Overlap of two stats' text, as a share of the smaller height, that counts as crowded. */
const CROWDED = 0.125;

/**
 * Whether two of Right now's numbers draw into each other: a theme's tall face reaches past its
 * line box (dashboard.mjs statsApart). Text areas of neighbouring stats overlap a little in every
 * face without the ink touching (the default face's 8u counts: 10%; Esports' condensed face: 15%),
 * so only an overlap past an eighth of the smaller height counts.
 */
function statsCrowded(box: HTMLElement): boolean {
  const drawn = [...box.querySelectorAll<HTMLElement>(".lanstage-widget__stat")].map((stat) => {
    // The text runs and the arrows only: the number and its label are flex items as wide as
    // their column, so a range over the whole stat would count their boxes, not the ink.
    const rects = [...stat.querySelectorAll(".lanstage-widget__trend")].map((a) =>
      a.getBoundingClientRect(),
    );
    const walk = stat.ownerDocument.createTreeWalker(stat, NodeFilter.SHOW_TEXT);
    for (let text = walk.nextNode(); text !== null; text = walk.nextNode()) {
      const range = stat.ownerDocument.createRange();
      range.selectNodeContents(text);
      rects.push(range.getBoundingClientRect());
    }
    const ink = rects.filter((r) => r.width > 0);
    return {
      left: Math.min(...ink.map((r) => r.left)),
      right: Math.max(...ink.map((r) => r.right)),
      top: Math.min(...ink.map((r) => r.top)),
      bottom: Math.max(...ink.map((r) => r.bottom)),
    };
  });
  return drawn.some((a, i) =>
    drawn.slice(i + 1).some((b) => {
      const shared = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      const least = Math.min(a.bottom - a.top, b.bottom - b.top);
      return a.left < b.right && b.left < a.right && shared > CROWDED * least;
    }),
  );
}

/**
 * Whether the card's parts reach into its padding at its foot: a flex column's scrollHeight does
 * not count its block-end padding, so a body over it showed through (#1023, the Info box).
 */
function pastFoot(box: HTMLElement): boolean {
  const { foot, px } = footOf(box);
  return [...box.children].some(
    (c) =>
      c.getClientRects().length > 0 &&
      getComputedStyle(c).position !== "absolute" &&
      c.getBoundingClientRect().bottom > foot + px,
  );
}

/**
 * Still too tall at the floors (#1023: Synthwave's wide face put a heading on three lines and its
 * body past the box's foot): the body ends in "…" on the last line the box holds, else goes, and
 * then the title does the same down to one line. The whole text is the ticker's line beside it.
 */
function clampParts(box: HTMLElement): (HTMLElement | null)[] {
  // The food box's pickup note, the holder's own words of any length, at the scale's meta floor
  // in Portrait's half venue rail (#1030): it ends in "…", else goes; the hub has it whole.
  if (box.matches(FOOD)) return [...box.querySelectorAll<HTMLElement>(".lanstage-widget__detail")];
  return [".lanstage-widget__body", ".lanstage-widget__title"].map((part) =>
    box.querySelector<HTMLElement>(`.lanstage-widget__level > ${part}`),
  );
}

function clearClamp(el: HTMLElement | null): void {
  if (el === null) return;
  delete el.dataset.clamp;
  el.style.removeProperty("-webkit-line-clamp");
}

function clampLines(box: HTMLElement, over: () => boolean): void {
  const parts = clampParts(box);
  parts.forEach(clearClamp);
  for (const [i, el] of parts.entries()) {
    if (el === null || !over()) continue;
    const s = getComputedStyle(el);
    const line = parseFloat(s.lineHeight) || parseFloat(s.fontSize) * 1.2;
    // The drawn height over the box's scale: the line height is a layout size.
    const height = el.getBoundingClientRect().height / scaleOf(box);
    let lines = Math.max(1, Math.round(height / line));
    el.dataset.clamp = "";
    el.style.setProperty("-webkit-line-clamp", String(lines));
    while (over() && lines > 1) {
      lines -= 1;
      el.style.setProperty("-webkit-line-clamp", String(lines));
    }
    // The body gives way whole before the title loses a line; the title keeps one at least. Every
    // pickup note of the food box may go, each before the pizzerias' names step down.
    if (over() && (i === 0 || box.matches(FOOD))) el.dataset.clamp = "gone";
  }
}

/** A claim in the hero, which may step under the hall's floors (`data-lanstage-under`, 1 to 3). */
const HERO_CLAIM = '.lanstage-region[data-role="hero"] > .lanstage-is-claim';
const UNDER = 3;

/** The largest step at which `over` is false, else the last. */
function stepDown(box: HTMLElement, over: () => boolean): void {
  let i = 0;
  box.style.setProperty("--lanstage-fit", "1");
  // A box on the type scale (type-scale.css) steps its parts a whole step down instead (#1030).
  box.dataset.lanstageDown = "0";
  while (over() && i < STEPS.length - 1) {
    i += 1;
    box.style.setProperty("--lanstage-fit", String(STEPS[i]));
    box.dataset.lanstageDown = String(i);
  }
}

/** The venue card's Wi-Fi: guests type its name and password, so neither is ever cut (#985). */
const TYPED = ["name", "password"]
  .map((part) => `.lanstage-widget--venue_info .lanstage-widget__${part}`)
  .join(", ");
/** The header's event name: beside a logo in a narrow header, a wide face ran it past its line. */
const BANNER =
  '.lanstage-region[data-role="header"] > .lanstage-widget--logo > .lanstage-widget__name';

/**
 * Each typed text on one line, stepped down the type scale while it runs past its line (#1030:
 * the name title → row → meta, the password already at meta; type-scale.css draws the step);
 * one too long even at meta wraps to lines of its own (`data-wrap`). The header's event name
 * steps band → row → meta the same way, and one too long even then ends in "…" (logo.css).
 */
export function fitTyped(root: ParentNode): void {
  for (const text of root.querySelectorAll<HTMLElement>(`${TYPED}, ${BANNER}`)) {
    if (text.clientWidth === 0) continue;
    const key = `${String(text.clientWidth)}:${measureEpoch()}:${text.textContent}`;
    if (text.dataset.fit === key) continue;
    delete text.dataset.wrap;
    const banner = text.matches(BANNER);
    const steps = banner
      ? ["band", "row", "meta"]
      : text.matches(".lanstage-widget__name")
        ? ["title", "row", "meta"]
        : ["meta"];
    const over = () => text.scrollWidth > text.clientWidth;
    for (const step of steps) {
      text.dataset.lanstageStep = step;
      if (!over()) break;
    }
    if (over() && !banner) text.dataset.wrap = "";
    text.dataset.fit = key;
  }
}

/** The graph's head (#1006): its heading and its peak on one line, whatever the theme's font. */
const HEADS = ".lanstage-widget--activity_graph > .lanstage-widget__head";
/** The peak in two balanced lines takes a little over half its one line's width. */
const STACKED = 0.56;
/**
 * The heads the step to meta reaches: a box's own, as guards.css sizes them. A claim's or a full
 * screen's heading keeps its size, so one too long there wraps without stepping the boxes' down.
 */
const STEPPED =
  '.lanstage-region:not([data-role="header"], [data-role="ticker"], [data-role="overlay"], [data-role="full"]) > .lanstage-widget:not(.lanstage-is-claim) > .lanstage-widget__head';

/**
 * Each graph's head fitted to one row (#1006), keeping one heading size on the screen (#1023,
 * guards.css): first a peak that does not fit stacks in two short lines beside its heading
 * ("peak 34 ·" over "Fri 22:00") and the gap halves; then every box's heading steps down together
 * (`data-heads-step` on the layout: the type scale's meta step, type-scale.css, #1030); then a
 * heading still too long closes up its tracking, then wraps to two lines. Only a word too long
 * even then ends in "…"
 * (graphs.css). The peaks step inline, in steps that hold over a theme's own sizes (in rem).
 */
export function fitHeads(root: ParentNode): void {
  const layout =
    root instanceof HTMLElement && root.matches(".lanstage-layout")
      ? root
      : root.querySelector<HTMLElement>(".lanstage-layout");
  if (layout === null) return;
  const heads = [...layout.querySelectorAll<HTMLElement>(HEADS)].filter((h) => h.clientWidth > 0);
  // Measured once per heads, their widths and the fonts and sheets; a new step is a new sheet.
  const keyOf = () =>
    `${heads.map((h) => `${String(h.clientWidth)}:${h.textContent}`).join("|")}:${measureEpoch()}`;
  if (layout.dataset.headsFit === keyOf()) return;
  const before = layout.dataset.headsStep ?? "";
  delete layout.dataset.headsStep;
  for (const head of heads)
    for (const el of [head, ...head.children]) {
      el.removeAttribute("style");
      el.removeAttribute("data-wrap");
    }
  const parts = heads.flatMap((head) => {
    const [title, meta] = [...head.children] as (HTMLElement | undefined)[];
    return title === undefined ? [] : [{ head, title, meta }];
  });
  const over = (p: { title: HTMLElement }) => textCut(p.title);
  for (const { head, meta, title } of parts) {
    if (meta === undefined || !over({ title })) continue;
    // The drawn width over the box's scale: the px set here are layout px (fit.ts `scaleOf`).
    const width = meta.getBoundingClientRect().width / scaleOf(head.parentElement ?? head);
    Object.assign(meta.style, { width: `${String(Math.ceil(width * STACKED))}px`, whiteSpace: "normal", textWrap: "balance", textAlign: "end", lineHeight: "1.1" }); // prettier-ignore
    head.style.columnGap = "calc(1 * var(--lanstage-u))";
  }
  // The type scale's one step down (#1030): every heading to meta, together, so they stay alike.
  let step = "";
  if (parts.some((p) => p.head.matches(STEPPED) && over(p))) {
    step = "meta";
    layout.dataset.headsStep = step;
  }
  for (const p of parts) if (over(p)) p.title.style.letterSpacing = "0.02em";
  // No step under meta: a heading still too long wraps to two balanced lines, whole, as a
  // list's name does (#1030; on main it shrank under 3.4u).
  for (const p of parts) if (over(p)) p.title.dataset.wrap = "";
  // Every box's heading changed size: the other fits measure again (their keys hold the epoch).
  if (step !== before) restyled();
  layout.dataset.headsFit = keyOf();
}
