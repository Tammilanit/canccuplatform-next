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
  // less room than its shape (the Dashboard hero's turn marks), steps them down; and Right now's
  // numbers, which since #1030 keep the type scale's steps in a portrait strip too.
  ...["countdown", "hot_game", "stats"].map(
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
/** The share of the layout's width and height a large hero covers at least. */
const LARGE = 0.6;

export function markWide(root: ParentNode): void {
  for (const box of root.querySelectorAll<HTMLElement>(BOXES))
    if (box.clientHeight > 0)
      box.toggleAttribute("data-wide", box.clientWidth >= 2.2 * box.clientHeight);
  // Top games' peak column (#1030, C2) only in a box of at least 60 % of the screen's width (the
  // Pulse hero is 63 %): in a narrower one it took the name's room and folded the 5th game.
  for (const box of root.querySelectorAll<HTMLElement>(".canccu-widget--top_games")) {
    const layout = box.closest(".canccu-layout");
    if (layout === null || box.clientWidth === 0) continue;
    box.toggleAttribute("data-roomy", box.clientWidth >= LARGE * layout.clientWidth);
  }
  // The large hero (#1030 D6): a hero of most of the screen, as the Pulse's, Split's and Hero's
  // and a grown showcase are, draws its number at the type scale's display step (type-scale.css).
  for (const box of root.querySelectorAll<HTMLElement>(
    '.canccu-region[data-role="hero"] > .canccu-widget',
  )) {
    const layout = box.closest(".canccu-layout");
    if (layout === null || box.clientHeight === 0) continue;
    const { width, height } = layout.getBoundingClientRect();
    box.toggleAttribute(
      "data-large",
      box.clientWidth >= LARGE * width && box.clientHeight >= LARGE * height,
    );
  }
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
    const inBox = box.matches(IN_BOX);
    const over = () =>
      box.scrollHeight > box.clientHeight ||
      (across && box.scrollWidth > box.clientWidth) ||
      (inBox && pastFoot(box)) ||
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
    // A claim in the hero keeps the hall's floors (type-scale.css) down to step 1, and gives up
    // its details first; only a card still cut then steps under them (#1088: never cut).
    const last = box.matches(HERO_CLAIM) ? FLOORS : STEPS.length - 1;
    stepDown(box, food ? () => (clampLines(box, over), over()) : over, last);
    // Still too tall at the last step: the card gives up its details line ("Posted just now",
    // the time left) before its words reach into its padding (#983, Portrait's hero), and fits
    // again without it.
    if (over() && !across && box.querySelector(".canccu-widget__details") !== null) {
      box.setAttribute("data-no-details", "");
      stepDown(box, over, last);
    }
    if (over() && last < STEPS.length - 1) stepDown(box, over);
    if (clamps) clampLines(box, over);
    box.dataset.fit = key;
  }
}

/** An announcement in a box of its own: the ticker runs its line beside it (compose/claims.ts). */
const IN_BOX =
  '.canccu-region:not([data-role="hero"], [data-role="ticker"], [data-role="full"], [data-role="overlay"]) > .canccu-widget--announcement';

/** Whether a stat of Right now's reaches into the box's padding at its foot. */
function statsPastFoot(box: HTMLElement): boolean {
  const stats = box.querySelectorAll<HTMLElement>(".canccu-widget__stat");
  if (stats.length === 0) return false;
  const s = getComputedStyle(box);
  const foot =
    box.getBoundingClientRect().bottom -
    parseFloat(s.borderBottomWidth) -
    parseFloat(s.paddingBottom);
  return [...stats].some((stat) => stat.getBoundingClientRect().bottom > foot + 1);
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
  const drawn = [...box.querySelectorAll<HTMLElement>(".canccu-widget__stat")].map((stat) => {
    // The text runs and the arrows only: the number and its label are flex items as wide as
    // their column, so a range over the whole stat would count their boxes, not the ink.
    const rects = [...stat.querySelectorAll(".canccu-widget__trend")].map((a) =>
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
  const s = getComputedStyle(box);
  const foot =
    box.getBoundingClientRect().bottom -
    parseFloat(s.borderBottomWidth) -
    parseFloat(s.paddingBottom);
  return [...box.children].some(
    (c) =>
      c.getClientRects().length > 0 &&
      getComputedStyle(c).position !== "absolute" &&
      c.getBoundingClientRect().bottom > foot + 1,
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
  if (box.matches(FOOD)) return [...box.querySelectorAll<HTMLElement>(".canccu-widget__detail")];
  return [".canccu-widget__body", ".canccu-widget__title"].map((part) =>
    box.querySelector<HTMLElement>(`.canccu-widget__level > ${part}`),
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
    let lines = Math.max(1, Math.round(el.getBoundingClientRect().height / line));
    el.dataset.clamp = "";
    el.style.setProperty("-webkit-line-clamp", String(lines));
    while (over() && lines > 1) {
      lines -= 1;
      el.style.setProperty("-webkit-line-clamp", String(lines));
    }
    // The body gives way whole before the title loses a line; the title keeps one at least.
    if (over() && i === 0) el.dataset.clamp = "gone";
  }
}

/** A claim in the hero, whose steps past `FLOORS` go under the hall's floors (type-scale.css). */
const HERO_CLAIM = '.canccu-region[data-role="hero"] > .canccu-is-claim';
const FLOORS = 1;

/** The largest step up to `last` at which `over` is false, else `last`. */
function stepDown(box: HTMLElement, over: () => boolean, last = STEPS.length - 1): void {
  let i = 0;
  box.style.setProperty("--canccu-fit", "1");
  // A box on the type scale (type-scale.css) steps its parts a whole step down instead (#1030).
  box.dataset.canccuDown = "0";
  while (over() && i < last) {
    i += 1;
    box.style.setProperty("--canccu-fit", String(STEPS[i]));
    box.dataset.canccuDown = String(i);
  }
}

/** The venue card's Wi-Fi: guests type its name and password, so neither is ever cut (#985). */
const TYPED = ["name", "password"]
  .map((part) => `.canccu-widget--venue_info .canccu-widget__${part}`)
  .join(", ");
/** The header's event name: beside a logo in a narrow header, a wide face ran it past its line. */
const BANNER = '.canccu-region[data-role="header"] > .canccu-widget--logo > .canccu-widget__name';

/**
 * Each typed text on one line, stepped down the type scale while it runs past its line (#1030:
 * the name title → row → meta, the password already at meta; type-scale.css draws the step);
 * one too long even at meta wraps to lines of its own (`data-wrap`). The header's event name
 * steps band → row → meta the same way, and one too long even then ends in "…" (logo.css).
 */
export function fitTyped(root: ParentNode): void {
  watchFonts();
  for (const text of root.querySelectorAll<HTMLElement>(`${TYPED}, ${BANNER}`)) {
    if (text.clientWidth === 0) continue;
    const key = `${String(text.clientWidth)}:${String(fontLoads)}:${String(styles)}:${text.textContent}`;
    if (text.dataset.fit === key) continue;
    delete text.dataset.wrap;
    const banner = text.matches(BANNER);
    const steps = banner
      ? ["band", "row", "meta"]
      : text.matches(".canccu-widget__name")
        ? ["title", "row", "meta"]
        : ["meta"];
    const over = () => text.scrollWidth > text.clientWidth;
    for (const step of steps) {
      text.dataset.canccuStep = step;
      if (!over()) break;
    }
    if (over() && !banner) text.dataset.wrap = "";
    text.dataset.fit = key;
  }
}

/** The graph's head (#1006): its heading and its peak on one line, whatever the theme's font. */
const HEADS = ".canccu-widget--activity_graph > .canccu-widget__head";
/** The peak in two balanced lines takes a little over half its one line's width. */
const STACKED = 0.56;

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
    root instanceof HTMLElement && root.matches(".canccu-layout")
      ? root
      : root.querySelector<HTMLElement>(".canccu-layout");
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
  const over = (p: { title: HTMLElement }) => p.title.scrollWidth > p.title.clientWidth + 1;
  for (const { head, meta, title } of parts) {
    if (meta === undefined || !over({ title })) continue;
    const width = meta.getBoundingClientRect().width;
    Object.assign(meta.style, { width: `${String(Math.ceil(width * STACKED))}px`, whiteSpace: "normal", textWrap: "balance", textAlign: "end", lineHeight: "1.1" }); // prettier-ignore
    head.style.columnGap = "calc(1 * var(--canccu-u))";
  }
  // The type scale's one step down (#1030): every heading to meta, together, so they stay alike.
  let step = "";
  if (parts.some(over)) {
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
