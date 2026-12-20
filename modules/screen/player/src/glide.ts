/**
 * Smooth progress bars (#922): every bar on the screen (the hero's rotation line and ring, the
 * countdowns' and codes' bars, the run of show's now line) is a
 * share of a span whose start and end are known. The whole-second tick sets each bar and records
 * its span here; each animation frame then moves it on the screen's own clock, so it glides
 * instead of stepping once a second. Within one span a bar never steps back for a small step of
 * the clock (corrected a little back, a state drawn again): it waits for the clock to catch up. A
 * step back of `HOLD_BACK_MS` or more is a clock that ran ahead, and the bar follows it at once.
 */

const ATTR = "data-lanstage-glide";
const HOLD_BACK_MS = 2000;

/** `fill` grows from 0 to 1 over the span; `left` counts down from 1 to 0. */
type Way = "fill" | "left";

interface Span {
  key: string;
  prop: string;
  from: number;
  to: number;
  way: Way;
  /** The share drawn last, the floor (`fill`) or ceiling (`left`) of the next. */
  drawn: number;
  /** The latest time drawn: a step back from it of `HOLD_BACK_MS` or more drops the floor. */
  at: number;
}

const spans = new WeakMap<HTMLElement, Span>();

const clamp = (n: number): number => Math.min(1, Math.max(0, n));

function shareAt(s: Pick<Span, "from" | "to" | "way">, nowMs: number): number {
  const filled = s.to > s.from ? clamp((nowMs - s.from) / (s.to - s.from)) : 1;
  return s.way === "fill" ? filled : 1 - filled;
}

function draw(el: HTMLElement, s: Span, nowMs: number): void {
  const share = shareAt(s, nowMs);
  if (nowMs <= s.at - HOLD_BACK_MS) {
    s.drawn = share;
    s.at = nowMs;
  } else {
    s.drawn = s.way === "fill" ? Math.max(s.drawn, share) : Math.min(s.drawn, share);
    s.at = Math.max(s.at, nowMs);
  }
  // Four places: a bar over an hour still moves by a fraction of a pixel a frame.
  const text = String(Math.round(s.drawn * 10_000) / 10_000);
  if (el.style.getPropertyValue(s.prop) !== text) el.style.setProperty(s.prop, text);
}

/** Draw `el`'s `prop` as its share of the span `from`–`to` at `nowMs`, and keep it gliding. */
export function setGlide(
  el: HTMLElement,
  prop: string,
  from: number,
  to: number,
  nowMs: number,
  way: Way = "fill",
): void {
  const key = `${prop} ${String(from)} ${String(to)} ${way}`;
  let s = spans.get(el);
  if (s?.key !== key) {
    s = { key, prop, from, to, way, drawn: way === "fill" ? 0 : 1, at: nowMs };
    spans.set(el, s);
  }
  el.setAttribute(ATTR, "");
  draw(el, s, nowMs);
}

/** Draw `el`'s `prop` at `value` and stop it gliding (a turn over, an unknown span). */
export function holdGlide(el: HTMLElement, prop: string, value: number): void {
  spans.delete(el);
  el.removeAttribute(ATTR);
  el.style.setProperty(prop, String(Math.round(clamp(value) * 10_000) / 10_000));
}

/** One animation frame: every gliding bar under `root` drawn at `nowMs`. */
export function glideFrame(root: ParentNode, nowMs: number): void {
  for (const el of root.querySelectorAll<HTMLElement>(`[${ATTR}]`)) {
    const s = spans.get(el);
    if (s !== undefined) draw(el, s, nowMs);
  }
}
