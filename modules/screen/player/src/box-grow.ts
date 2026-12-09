/**
 * Portrait's boxes take the type their room allows (#984). Below the hero each box spans the
 * screen's width, and at the screen's unit its widget read as a fraction of the hero; some drew
 * smaller than the same widget in landscape's box of about the same area (Right now's numbers).
 * So, on a portrait layout, a box's widget, the header's two halves too, takes its unit up to 4/3
 * of the screen's (the portrait row's height over landscape's, as the ticker has it, screen.css),
 * the largest step at which it still shows all it showed at the screen's unit: no more lines,
 * nothing past its box or its turn marks, no text cut short, no row folded away. Widgets that fit
 * their boxes themselves keep the screen's unit: the announcements and claims (fit.ts), the lists
 * (rows-fit.ts, rows-grow.ts), whose rows would otherwise trade places with the bigger type, and
 * the widgets whose type the box sizes (#980: box-fill.css, the food box outside the venue rail).
 * The food box (fit.ts) and the coming hours (timeline-fit.ts) only ever step down, so they grow
 * here like the rest: a grown step that would make the hours fold a label away or the food text
 * wrap further shows less than at the screen's unit, and is refused. So does Moments' pizza claim,
 * which draws as the food box does, across a portrait screen's width (`claim-food-long`).
 */
import { measureEpoch } from "./fit.js";
import { overflows } from "./rows-fit.js";

const STEPS = [4 / 3, 1.25, 1.17, 1.08];

const BOXES =
  '.canccu-region:not([data-role="hero"], [data-role="ticker"], [data-role="full"], [data-role="overlay"], [data-role="backdrop"]) > .canccu-widget';
const OWN_FIT = [
  ".canccu-is-claim:not(.canccu-widget--food_status)",
  ...["announcement", "now_playing", "top_games", "voice_rooms", "countdown", "hot_game"].map(
    (type) => `.canccu-widget--${type}`,
  ),
  // Sized by their box (box-fill.css, food.css, #980): the box decides, a step would fight it.
  ".canccu-layout--pulse_portrait .canccu-region > .canccu-widget--stats",
  '.canccu-region:is([data-role="rail"], :not([data-role])) > .canccu-widget--food_status',
].join(", ");

/** The text the box draws, as its nodes: what must stay whole as it grows. */
function texts(w: HTMLElement): Text[] {
  const out: Text[] = [];
  const walk = w.ownerDocument.createTreeWalker(w, 4 /* NodeFilter.SHOW_TEXT */);
  for (let n = walk.nextNode(); n !== null; n = walk.nextNode()) {
    const el = n.parentElement;
    if (el === null || (n.textContent ?? "").trim() === "" || !el.checkVisibility()) continue;
    if (el.getBoundingClientRect().height > 0) out.push(n as Text);
  }
  return out;
}

/** How many lines `spans` (each a top and a foot) stand on: side by side, of any size, one. */
function linesIn(spans: [number, number][]): number {
  spans.sort((a, b) => a[0] - b[0]);
  let lines = 0;
  let foot = -Infinity;
  for (const [top, bottom] of spans) {
    if ((top + bottom) / 2 > foot) {
      lines += 1;
      foot = bottom;
    } else foot = Math.max(foot, bottom);
  }
  return lines;
}

/** What the box shows at the screen's unit, which every larger step must still show. */
interface Shown {
  pieces: number;
  /** The lines across the box: pieces of a row that no longer fit beside each other add some. */
  lines: number;
  /** Each piece's own lines, summed: a name that wraps in a column adds some. */
  wraps: number;
}

function shownOf(shown: readonly Text[]): Shown {
  const range = shown[0]?.ownerDocument.createRange();
  const all: [number, number][] = [];
  let wraps = 0;
  for (const n of shown) {
    range?.selectNodeContents(n);
    const own: [number, number][] = [];
    for (const r of range?.getClientRects() ?? []) if (r.height > 0) own.push([r.top, r.bottom]);
    wraps += linesIn(own);
    all.push(...own);
  }
  return { pieces: shown.length, lines: linesIn(all), wraps };
}

/**
 * Whether `w` shows as much as `at` says, on no more lines, each piece inside its box, above its
 * turn marks and not cut short.
 */
function whole(w: HTMLElement, at: Shown): boolean {
  if (overflows(w) || w.scrollWidth > w.clientWidth) return false;
  const shown = texts(w);
  const now = shownOf(shown);
  if (now.pieces !== at.pieces || now.lines > at.lines || now.wraps > at.wraps) return false;
  // Inside the card's padding, not only its edge: Terminal's rem of padding let a grown rail set
  // its next item 2 px from the edge (#1023), and the layout guard fails text at the edge.
  const b = w.getBoundingClientRect();
  const s = getComputedStyle(w);
  const px = (v: string) => parseFloat(v) || 0;
  const box = {
    left: b.left + px(s.borderLeftWidth) + px(s.paddingLeft),
    right: b.right - px(s.borderRightWidth) - px(s.paddingRight),
    bottom: b.bottom - px(s.borderBottomWidth) - px(s.paddingBottom),
  };
  const marks = w.parentElement?.querySelector<HTMLElement>(":scope > .canccu-rotation");
  const foot =
    marks !== null && marks !== undefined && marks.checkVisibility()
      ? Math.min(box.bottom, marks.getBoundingClientRect().top)
      : box.bottom;
  return shown.every((n) => {
    const el = n.parentElement as HTMLElement;
    const r = el.getBoundingClientRect();
    const cut = el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1;
    return !cut && r.left >= box.left - 1 && r.right <= box.right + 1 && r.bottom <= foot + 1;
  });
}

function setUnit(w: HTMLElement, unit: string | null): void {
  // The turn marks' fit (marks-room.ts) scales the parts from the box's unit: measured afresh.
  for (const part of w.children)
    if (part instanceof HTMLElement) part.style.removeProperty("--canccu-u");
  delete w.dataset.marksFit;
  if (unit === null) w.style.removeProperty("--canccu-u");
  else w.style.setProperty("--canccu-u", unit);
}

function reset(w: HTMLElement): void {
  if (w.dataset.grow === undefined) return;
  setUnit(w, null);
  delete w.dataset.grow;
  delete w.dataset.growStep;
  delete w.dataset.growShown;
}

export function growPortraitBoxes(root: HTMLElement): void {
  const portrait = root.clientHeight > root.clientWidth;
  for (const w of root.querySelectorAll<HTMLElement>(BOXES)) {
    if (!portrait || w.matches(OWN_FIT)) {
      reset(w);
      continue;
    }
    if (w.clientHeight === 0) continue;
    // Digits as one: a count that ticks keeps its step, checked below in case it outgrows it.
    const text = w.textContent.replace(/\d/g, "0");
    const key = `${String(w.clientWidth)}x${String(w.clientHeight)}:${measureEpoch()}:${text}`;
    let below = Infinity;
    if (w.dataset.grow === key) {
      const step = w.dataset.growStep;
      const [pieces = 0, lines = 0, wraps = 0] = (w.dataset.growShown ?? "").split(":").map(Number);
      if (step === undefined || whole(w, { pieces, lines, wraps })) continue;
      // Outgrown at its step (a longer count): only the smaller steps.
      below = Number(step);
    }
    setUnit(w, null);
    const region = w.parentElement;
    const unit =
      region === null ? NaN : parseFloat(getComputedStyle(region).getPropertyValue("--canccu-u"));
    const at = shownOf(texts(w));
    w.dataset.grow = key;
    w.dataset.growShown = [at.pieces, at.lines, at.wraps].join(":");
    delete w.dataset.growStep;
    if (!Number.isFinite(unit) || !whole(w, at)) continue;
    for (const step of STEPS.filter((s) => s < below)) {
      setUnit(w, `${String(unit * step)}px`);
      if (whole(w, at)) {
        w.dataset.growStep = String(step);
        break;
      }
    }
    if (w.dataset.growStep === undefined) setUnit(w, null);
  }
}
