/**
 * A long announcement fits its box (contracts/moments.md, Templates and placeholders; E17): its
 * title and body are written at the look's size and step down while the text overflows the card,
 * never below half, and claims.css holds the type at the readability floor besides. The step is
 * `--canccu-fit`, which claims.css and hero.css multiply into the type sizes, so a theme keeps its
 * own scale. A storyboard's step at hero size (hero.css, #625) steps down the same way, also while
 * a word runs out across its box: a sting's one word at 230 px is wider than a narrow hero; and so
 * do the food box (food.css), and a countdown and a hot game in any box (box-fill.css, claims.css).
 */
const STEPS = [1, 0.85, 0.72, 0.6, 0.5];
const FOOD = ".canccu-widget--food_status";
/**
 * An announcement anywhere; a claim's step of the types hero.css draws large; the food box, whose
 * pizzeria and pickup note are the holder's own words, of any length (#775), but not as the
 * ticker's one line, which runs along the edge as the ticker's own.
 */
const FITTED = [
  ".canccu-widget--announcement",
  ...["sting", "title_card", "countdown", "qr", "photo"].map(
    (type) => `.canccu-widget--${type}.canccu-is-claim`,
  ),
  `.canccu-region:not([data-role="ticker"]) > ${FOOD}`,
  // A countdown and a hot game sized to their box (#980): a wide display font, or a box with
  // less room than its shape (the Dashboard hero's turn marks), steps them down.
  ...["countdown", "hot_game"].map(
    (type) =>
      `.canccu-region:not([data-role="header"], [data-role="ticker"]) > .canccu-widget--${type}`,
  ),
].join(", ");

/** Web fonts loaded so far: a late font reflows the text, so every box is measured again. */
let fontLoads = 0;
/** The look's sheets swapped so far (theme-sheets.ts): new sheets reflow the text too, #900 C. */
let styles = 0;

/** What a box's measure depends on besides its text and size: the fonts and sheets so far. */
export function measureEpoch(): string {
  watchFonts();
  return `${String(fontLoads)}:${String(styles)}`;
}

/** Say that the look's sheets changed: every box is measured again on its next fit. */
export function restyled(): void {
  styles += 1;
}
const watched = new WeakSet<object>();

function watchFonts(): void {
  const fonts = (globalThis.document as Document | undefined)?.fonts as EventTarget | undefined;
  if (fonts === undefined || watched.has(fonts)) return;
  watched.add(fonts);
  fonts.addEventListener("loadingdone", () => {
    fontLoads += 1;
  });
}

const BOXES =
  '.canccu-region:not([data-role="hero"], [data-role="ticker"], [data-role="full"], [data-role="overlay"], [data-role="backdrop"]) > .canccu-widget';

/**
 * A box at least 2.2 times as wide as high is wide (`data-wide`): there its widget sets its parts
 * side by side (food.css, box-wide.css, #984), which stacked would fill the height and leave the
 * width empty. Set before the fits, which measure that shape. A container query cannot do it: a
 * box cannot query its own size. Landscape's widest boxes beside the hero, a claim at about 1.9,
 * stay stacked.
 */
export function markWide(root: ParentNode): void {
  for (const box of root.querySelectorAll<HTMLElement>(BOXES))
    if (box.clientHeight > 0)
      box.toggleAttribute("data-wide", box.clientWidth >= 2.2 * box.clientHeight);
}

export function fitAnnouncements(root: ParentNode): void {
  watchFonts();
  for (const box of root.querySelectorAll<HTMLElement>(FITTED)) {
    // Not laid out yet (a layout before the player mounts it): it waits for a tick on the page.
    if (box.clientHeight === 0) continue;
    // Measured once per text, box size and font set; the player's tick brings a fresh measure.
    const key = `${String(box.clientWidth)}x${String(box.clientHeight)}:${String(fontLoads)}:${String(styles)}:${box.textContent}`;
    if (box.dataset.fit === key) continue;
    // An announcement in the ticker role runs one line along the edge, wider than its box.
    const across = !box.classList.contains("canccu-widget--announcement");
    const over = () =>
      box.scrollHeight > box.clientHeight || (across && box.scrollWidth > box.clientWidth);
    box.removeAttribute("data-no-details");
    stepDown(box, over);
    // Still too tall at the last step: the card gives up its details line ("Posted just now",
    // the time left) before its words reach into its padding (#983, Portrait's hero), and fits
    // again without it.
    if (over() && !across && box.querySelector(".canccu-widget__details") !== null) {
      box.setAttribute("data-no-details", "");
      stepDown(box, over);
    }
    box.dataset.fit = key;
  }
}

/** The largest step at which `over` is false, else the last. */
function stepDown(box: HTMLElement, over: () => boolean): void {
  let i = 0;
  box.style.setProperty("--canccu-fit", "1");
  while (over() && i < STEPS.length - 1) {
    i += 1;
    box.style.setProperty("--canccu-fit", String(STEPS[i]));
  }
}

/** The venue card's Wi-Fi: guests type its name and password, so neither is ever cut (#985). */
const TYPED = ["name", "password"]
  .map((part) => `.canccu-widget--venue_info .canccu-widget__${part}`)
  .join(", ");

/**
 * Each typed text on one line, stepped down while it runs past its line (rail.css holds the
 * readability floor); one too long even at the floor wraps to lines of its own (`data-wrap`),
 * which a theme that sizes the text itself, and so ignores the step, gets at once.
 */
export function fitTyped(root: ParentNode): void {
  watchFonts();
  for (const text of root.querySelectorAll<HTMLElement>(TYPED)) {
    if (text.clientWidth === 0) continue;
    const key = `${String(text.clientWidth)}:${String(fontLoads)}:${String(styles)}:${text.textContent}`;
    if (text.dataset.fit === key) continue;
    delete text.dataset.wrap;
    let i = 0;
    text.style.setProperty("--canccu-fit", "1");
    const over = () => text.scrollWidth > text.clientWidth;
    while (over() && i < STEPS.length - 1) {
      i += 1;
      text.style.setProperty("--canccu-fit", String(STEPS[i]));
    }
    if (over()) text.dataset.wrap = "";
    text.dataset.fit = key;
  }
}

/** The graph's head (#1006): its heading and its peak on one line, whatever the theme's font. */
const HEADS = ".canccu-widget--activity_graph > .canccu-widget__head";
/** The readable floor: test/stack/readability.mjs's 2.5 % of the screen's short side, and a hair. */
const FLOOR = 0.0255;
/** The peak in two balanced lines takes a little over half its one line's width. */
const STACKED = 0.56;

/**
 * A head fitted to one row, in steps that each hold over a theme's own sizes (Synthwave's heading
 * is in rem), so all inline: the heading and the peak step down together, never under the
 * readable floor; then the peak stacks in two short lines beside the heading ("peak 34 ·" over
 * "Fri 22:00"), the gap halves and the heading's wide tracking closes up. Only a heading still too
 * long then ends in "…" (graphs.css).
 */
export function fitHeads(root: ParentNode): void {
  for (const head of root.querySelectorAll<HTMLElement>(HEADS)) {
    if (head.clientWidth === 0) continue;
    const key = `${String(head.clientWidth)}:${measureEpoch()}:${head.textContent}`;
    if (head.dataset.fit === key) continue;
    const [title, meta] = [...head.children] as (HTMLElement | undefined)[];
    if (title === undefined) continue;
    const parts = meta === undefined ? [title] : [title, meta];
    for (const el of [head, ...parts]) el.removeAttribute("style");
    const view = head.ownerDocument.defaultView;
    const floor = FLOOR * Math.min(view?.innerWidth ?? 0, view?.innerHeight ?? 0);
    const sizes = parts.map((el) => parseFloat(getComputedStyle(el).fontSize) || 0);
    const over = () => title.scrollWidth > title.clientWidth + 1;
    for (let i = 1; over() && i < STEPS.length; i += 1) {
      const step = STEPS[i] ?? 1;
      parts.forEach((el, j) => {
        const size = sizes[j] ?? 0;
        el.style.fontSize = `${String(Math.min(size, Math.max(floor, size * step)))}px`;
      });
    }
    if (over() && meta !== undefined) {
      const width = meta.getBoundingClientRect().width;
      Object.assign(meta.style, { width: `${String(Math.ceil(width * STACKED))}px`, whiteSpace: "normal", textWrap: "balance", textAlign: "end", lineHeight: "1.1" }); // prettier-ignore
      head.style.columnGap = "calc(1 * var(--canccu-u))";
    }
    if (over()) title.style.letterSpacing = "0.02em";
    head.dataset.fit = key;
  }
}
