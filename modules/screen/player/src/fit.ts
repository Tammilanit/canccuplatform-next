/**
 * What every fit measures against (#1088: the engine, fit-engine.ts, and the text profile,
 * fit-text.ts): the fonts and sheets so far, which make a box measure again, and the shape marks
 * the fits read (`data-wide`, `data-roomy`, `data-large`).
 */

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
/**
 * The box's own scale: Arcade's entrance draws a new box at `scale(0.94)` (screen.css), in the
 * tick that fits it. Rects are drawn sizes, while a fit's room, padding and the widths it sets are
 * layout sizes, so a fitter divides rects by it (or scales its px by it); a fit measured
 * mid-entrance would keep its narrower result once the box is whole (#1188: two names cut in "…"),
 * as its key holds no scale.
 */
export function scaleOf(box: Element): number {
  const transform = getComputedStyle(box).transform;
  if (transform === "" || transform === "none" || typeof DOMMatrixReadOnly !== "function") return 1;
  const m = new DOMMatrixReadOnly(transform);
  return Math.hypot(m.a, m.b) || 1;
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
  '.lanstage-region:not([data-role="hero"], [data-role="ticker"], [data-role="full"], [data-role="overlay"], [data-role="backdrop"]) > .lanstage-widget';

/**
 * A box at least 2.2 times as wide as high is wide (`data-wide`): there its widget sets its parts
 * side by side (food.css, box-wide.css, #984), which stacked would fill the height and leave the
 * width empty. Set before the fits, which measure that shape. A container query cannot do it: a
 * box cannot query its own size. Landscape's widest boxes beside the hero, a claim at about 1.9,
 * stay stacked.
 */
/** The share of the layout's width and height a large hero covers at least. */
const LARGE = 0.6;

export function markWide(root: ParentNode): void {
  for (const box of root.querySelectorAll<HTMLElement>(BOXES))
    if (box.clientHeight > 0)
      box.toggleAttribute("data-wide", box.clientWidth >= 2.2 * box.clientHeight);
  // Top games' peak column (#1030, C2) only in a box of at least 60 % of the screen's width (the
  // Pulse hero is 63 %): in a narrower one it took the name's room and folded the 5th game.
  for (const box of root.querySelectorAll<HTMLElement>(".lanstage-widget--top_games")) {
    const layout = box.closest(".lanstage-layout");
    if (layout === null || box.clientWidth === 0) continue;
    box.toggleAttribute("data-roomy", box.clientWidth >= LARGE * layout.clientWidth);
  }
  // The large hero (#1030 D6): a hero of most of the screen, as the Pulse's, Split's and Hero's
  // and a grown showcase are, draws its number at the type scale's display step (type-scale.css).
  for (const box of root.querySelectorAll<HTMLElement>(
    '.lanstage-region[data-role="hero"] > .lanstage-widget',
  )) {
    const layout = box.closest(".lanstage-layout");
    if (layout === null || box.clientHeight === 0) continue;
    const { width, height } = layout.getBoundingClientRect();
    box.toggleAttribute(
      "data-large",
      box.clientWidth >= LARGE * width && box.clientHeight >= LARGE * height,
    );
  }
}

/**
 * Whether one line's text runs past its box's content edge by any amount. scrollWidth rounds to
 * whole px, so a text 0.4 px too wide reads as fitting while `text-overflow: ellipsis` already
 * draws "…" (#1585). The text's drawn edges against the content box's, both scaled alike: not its
 * width, which leaves out what stands beside it (a theme's `::before` mark and a flex gap).
 */
export function textCut(el: HTMLElement): boolean {
  if (el.offsetWidth === 0) return false;
  const range = el.ownerDocument.createRange();
  range.selectNodeContents(el);
  const box = el.getBoundingClientRect();
  const text = range.getBoundingClientRect();
  const cs = getComputedStyle(el);
  const scale = box.width / el.offsetWidth;
  return (
    text.left < box.left + parseFloat(cs.paddingLeft) * scale - 0.01 ||
    text.right > box.right - parseFloat(cs.paddingRight) * scale + 0.01
  );
}
