/**
 * The energy level and the motion vocabulary on a screen (contracts/screen.md, Motion and burn-in
 * drift; contracts/theming.md, Motion vocabulary): the level and pack as classes on `<body>`, a
 * number roll or split-flap where a value changed, a sweep (and at party a pop or tilt) on a box
 * whose content changed, and the countdown's spotlight in its last five minutes. The looks are CSS
 * (motion.css); this decides what plays when, so the one-spotlight and 10-second rules hold.
 */
import { MOTION_LEVELS } from "@lanstage/ui";
import type { MotionLevel, MotionStyle } from "@lanstage/ui";
import { ChangeGlow } from "./change-glow.js";

// The level names and the style's choices are the shared vocabulary's (packages/ui, motion.ts).
export type Level = MotionLevel;

/** Each effect's length at `normal` speed (the contract's table); motion.css keeps the same. */
export const FX_MS = { roll: 700, flap: 600, sweep: 1100, pop: 450, tilt: 450, burst: 900 };
const SPEED = { slower: 1.4, normal: 1, faster: 0.75 } as const;
/** The countdown's spotlight holds from five minutes before its start until the start. */
export const SPOTLIGHT_LEAD_MS = 5 * 60_000;
/** A screen starts at most one spotlight every 10 seconds; another waits its turn. */
export const SPOTLIGHT_GAP_MS = 10_000;

/**
 * The level the screen draws: the device's reduced motion makes it `none`; a state from a server
 * that predates `motion_level` gives `moderate`, which stands for `lively`.
 */
export function levelOf(
  display: { motion_level?: unknown; motion?: unknown } | undefined,
  reducedMotion: boolean,
): Level {
  if (reducedMotion) return "none";
  const level = MOTION_LEVELS.find((l) => l === display?.motion_level);
  if (level !== undefined) return level;
  const motion = display?.motion;
  return motion === "calm" || motion === "none" ? motion : "lively";
}

// A count with its unit rolls too: Top games' "241 h" (#1183).
const NUMBER = /^[+−-]?\d[\d\s.,]*(?:%|\s?h)?$/;
// Only `:` makes a time: a decimal such as `12.50` is a number, and rolls.
const TIME = /^\d{1,2}:\d{2}$/;
/** Widgets whose values move by themselves every second or minute: no effect for those. */
const LIVE = new Set(["clock", "ticker"]);
/**
 * Widgets whose updates are quiet (#1183, the product owner on the tournament: "no update effect,
 * simply a subtle change"): their numbers roll, but no glow, sweep, pop or tilt crosses the box.
 */
const QUIET = new Set(["tournament"]);

const isCountdown = (el: Element): boolean =>
  el.matches("time[data-lanstage-countdown], .lanstage-widget__bar, .lanstage-widget__bar *");

/** An element's own text, its children's left out: a number beside its trend arrow or move. */
const ownText = (el: Element): string =>
  [...el.childNodes]
    .filter((n) => n.nodeType === 3)
    .map((n) => n.textContent ?? "")
    .join("")
    .trim();

/**
 * The elements of a box that carry its content, each with its own text, the running countdown left
 * out: the leaves, and a number laid out with its marks (#1183: Right now's online with its trend
 * arrow, Top games' hours with the row's move).
 */
function holders(box: Element): Element[] {
  return [...box.querySelectorAll("*")].filter(
    (el) =>
      (el.childElementCount === 0 || ownText(el) !== "") &&
      !isCountdown(el) &&
      !el.closest(".lanstage-fx-layer"),
  );
}

const ROW = ".lanstage-widget__row, .lanstage-widget__tw-race-row";
const NAME = ".lanstage-widget__name, .lanstage-widget__tw-bar-name";

/** A holder's own classes: not the motion's (a value still rolling) nor the marks of an update. */
const roleOf = (el: Element): string =>
  [...el.classList].filter((c) => !c.startsWith("lanstage-fx") && !c.startsWith("lanstage-is-")).join(" "); // prettier-ignore

/**
 * Each holder's key, so a value is matched with its own before a redraw though the list grew or
 * its rows changed places (#1183): a named row's holders by the name and their place in the row.
 * The others by their classes, in their order. Only when a class's count of holders changed (a row
 * added or gone) does one whose text is as `before` had it take that key, so a row added above rolls
 * no unchanged number and flaps no unchanged time (#1256); with the count unchanged the values
 * changed in place, and pairing by text there would hand one holder another's old key.
 */
export function holderKeys(
  box: Element,
  before?: ReadonlyMap<string, string>,
): Map<string, Element> {
  const keys = new Map<string, Element>();
  const free: Element[] = [];
  const all = holders(box);
  for (const el of all) {
    const row = el.closest(ROW);
    const name = row?.querySelector(NAME)?.textContent.trim();
    if (row === null || name === undefined || name === "") free.push(el);
    else keys.set(`${name}\u0000${String([...row.querySelectorAll("*")].indexOf(el))}`, el);
  }
  const counts = (roles: Iterable<string>) => {
    const n = new Map<string, number>();
    for (const r of roles) n.set(r, (n.get(r) ?? 0) + 1);
    return n;
  };
  const now = counts(free.map((el) => `${roleOf(el)}#`));
  const had = counts(
    [...(before?.keys() ?? [])].flatMap((k) =>
      k.includes("\u0000") ? [] : (/^.*#(?=\d+$)/.exec(k) ?? []),
    ),
  );
  const used = new Set<string>();
  const left: Element[] = [];
  for (const el of free) {
    const role = `${roleOf(el)}#`;
    if (now.get(role) === (had.get(role) ?? 0)) {
      left.push(el);
      continue;
    }
    const text = ownText(el);
    const same = [...(before ?? [])].find(
      ([key, was]) => was === text && key.startsWith(role) && !used.has(key),
    );
    if (same === undefined) left.push(el);
    else {
      used.add(same[0]);
      keys.set(same[0], el);
    }
  }
  const next = new Map<string, number>();
  for (const el of left) {
    const role = `${roleOf(el)}#`;
    let n = next.get(role) ?? 0;
    while (used.has(`${role}${String(n)}`)) n += 1;
    next.set(role, n + 1);
    used.add(`${role}${String(n)}`);
    keys.set(`${role}${String(n)}`, el);
  }
  // In the box's order, as the next tick lists them: the layer compares the texts as listed, and
  // the matched first would read an unchanged box as changed at that tick (#1331).
  const keyOf = new Map([...keys].map(([key, el]) => [el, key]));
  const ordered = new Map<string, Element>();
  for (const el of all) {
    const key = keyOf.get(el);
    if (key !== undefined) ordered.set(key, el);
  }
  return ordered;
}

function typeOf(box: Element): string {
  const cls = [...box.classList].find((c) => c.startsWith("lanstage-widget--"));
  return cls === undefined ? "" : cls.slice("lanstage-widget--".length);
}

/** The start of the running countdown in a box, if it starts within the lead. */
function countdownIn(box: Element, now: number): number | null {
  for (const el of box.querySelectorAll("time[data-lanstage-countdown][datetime]")) {
    const start = Date.parse(el.getAttribute("datetime") ?? "");
    const left = start - now;
    if (left > 0 && left <= SPOTLIGHT_LEAD_MS) return start;
  }
  return null;
}

const SPOTLIGHT_PARTS = ["outline", "glow", "trace", "pop", "burst"] as const;

export class MotionLayer {
  private seen = new WeakMap<Element, Map<string, string>>();
  private lastSpotlight = Number.NEGATIVE_INFINITY;
  private pending: Element | null = null;
  /** The spotlit countdown, with the level and hype phase its parts were picked for. */
  private countdown: { box: Element; level: Level; hype: string | undefined } | null = null;
  /**
   * The starts whose ring burst has played: it marks the 5-minute point once, not each time the
   * rotation brings the countdown's box back.
   */
  private burst = new Set<number>();
  private partyTurn = 0;
  private readonly glow = new ChangeGlow();
  /** The hype's phase (#787 D13), or undefined from a server that sends none: the level alone. */
  private hype: string | undefined;
  /** The state version last drawn, and whether this tick drew a newer one. */
  private version: number | undefined;
  private newState = true;

  constructor(private readonly body: HTMLElement) {}

  /** Once per tick, after the regions are drawn and the countdowns filled. */
  apply(
    root: ParentNode,
    level: Level,
    style: MotionStyle,
    now: number,
    hype?: string,
    version?: number,
  ): void {
    this.hype = hype;
    // A change the screen's own clock makes (a rotation's text, a time that ticks) is no news.
    this.newState = version === undefined || version !== this.version;
    this.version = version;
    this.mark(level, style);
    // A box still waiting to fade in is not shown yet: its spotlight starts when it is. A box's
    // shown chip comes first: "next starts in" owns the 5-minute spotlight (widgets.md, #919).
    const boxes = [
      ...root.querySelectorAll(".lanstage-region__chip:not([hidden]) > .lanstage-widget"),
      ...root.querySelectorAll(
        ".lanstage-region > .lanstage-widget.lanstage-is-active:not(.lanstage-slot--in)",
      ),
    ];
    for (const box of boxes) this.changes(box, level, style, now);
    this.spotlightCountdown(boxes, level, style, now);
    this.sweep(level, style, now);
    this.glow.apply(now);
  }

  /**
   * What the hype lets through within the level (#787 D13): numbers roll at any hype, the sweep
   * while it builds, the pop, tilt and ring burst only while the big item is live.
   */
  private allows(effect: "sweep" | "pop"): boolean {
    const h = this.hype;
    if (h === undefined) return true;
    return effect === "sweep" ? h === "building" || h === "live" : h === "live";
  }

  /** The level and pack the body draws (`lanstage-motion--<level>`, `lanstage-motion-pack--<pack>`). */
  mark(level: Level, style: MotionStyle): void {
    const want = [`lanstage-motion--${level}`, `lanstage-motion-pack--${style.pack}`];
    for (const cls of [...this.body.classList]) {
      if (cls.startsWith("lanstage-motion") && !want.includes(cls)) this.body.classList.remove(cls);
    }
    this.body.classList.add(...want);
  }

  /** A box drawn again with new data: rolls and flaps on the changed values, a sweep queued. */
  private changes(box: Element, level: Level, style: MotionStyle, at: number): void {
    const before = this.seen.get(box);
    const now = holderKeys(box, before);
    const texts = new Map([...now].map(([key, el]) => [key, ownText(el)]));
    this.seen.set(box, texts);
    if (before === undefined || LIVE.has(typeOf(box))) return;
    const flat = (m: Map<string, string>) => [...m.values()].join("\u0000");
    if (flat(before) === flat(texts)) return;
    const quiet = QUIET.has(typeOf(box));
    // The glow shows at none too, as a still outline (#787 D11); nothing else moves there. A quiet
    // box never glows, or the tournament stage would glow after every update (#1183).
    if (this.newState && !quiet) this.glow.mark(box, at);
    if (level === "none") return;
    for (const [key, text] of texts) {
      const was = before.get(key);
      if (was === undefined || text === was) continue;
      const kind = TIME.test(text) ? "flap" : NUMBER.test(text) ? "roll" : null;
      const el = now.get(key);
      if (kind === null || el === undefined) continue;
      // An inline value moves as an inline block; one laid out with its marks keeps its display.
      const inline = getComputedStyle(el).display === "inline";
      this.play(el, inline ? [kind, "inline"] : [kind], FX_MS[kind], style);
    }
    // A change the screen's clock makes is no news either: a full-screen announcement's "Posted 3
    // min ago" turning with the minute swept and popped the whole card (#1183, the lead's clip 13).
    if (quiet || !this.newState) return;
    if ((level === "lively" || level === "party") && this.allows("sweep")) this.pending = box;
  }

  /** The queued sweep, once no spotlight holds and the last one started 10 seconds ago. */
  private sweep(level: Level, style: MotionStyle, now: number): void {
    const box = this.pending;
    if (box === null) return;
    if (!box.isConnected || (level !== "lively" && level !== "party")) {
      this.pending = null;
      return;
    }
    if (this.countdown !== null || now - this.lastSpotlight < SPOTLIGHT_GAP_MS) return;
    this.pending = null;
    this.lastSpotlight = now;
    this.layer(box, "sweep", FX_MS.sweep, style);
    if (level === "party" && this.allows("pop")) {
      // A small move of the whole box after the sweep, pop and tilt in turn.
      const move = this.partyTurn++ % 2 === 0 ? "pop" : "tilt";
      this.play(box, [move], FX_MS.sweep + FX_MS[move], style);
    }
  }

  private spotlightCountdown(
    boxes: Element[],
    level: Level,
    style: MotionStyle,
    now: number,
  ): void {
    const held = this.countdown;
    let box: Element | null = null;
    let start: number | null = null;
    for (const b of boxes) {
      start = countdownIn(b, now);
      if (start !== null) {
        box = b;
        break;
      }
    }
    if (held !== null && held.box !== box) {
      held.box.classList.remove("lanstage-spotlight", ...SPOTLIGHT_PARTS.map(part));
      traceOn(held.box, false);
      this.countdown = null;
    }
    if (box === null || start === null) return;
    if (this.countdown === null) {
      if (now - this.lastSpotlight < SPOTLIGHT_GAP_MS) return;
      this.lastSpotlight = now;
    } else if (
      this.countdown.level === level &&
      this.countdown.hype === this.hype &&
      box.classList.contains("lanstage-spotlight")
    ) {
      // An in-place redraw (screen.ts) takes the box's layers: the trace's goes on again.
      traceOn(box, box.classList.contains(part("trace")));
      return;
    }
    const parts = spotlightParts(level, style).filter(
      (p) => (p !== "pop" && p !== "burst") || this.allows("pop"),
    );
    box.classList.remove(...SPOTLIGHT_PARTS.map(part));
    box.classList.add("lanstage-spotlight", ...parts.map(part));
    traceOn(box, parts.includes("trace"));
    // The ring burst at the 5-minute mark is a layer of its own, gone once played: beside the
    // box in its region, as the box clips what it holds and the ring spreads out from its edge.
    if (parts.includes("burst") && !this.burst.has(start)) {
      this.burst.add(start);
      const ring = this.layer(box.parentElement ?? box, "burst", FX_MS.burst, style);
      spread(ring, box);
    }
    this.countdown = { box, level, hype: this.hype };
  }

  private play(el: Element, kinds: string[], ms: number, style: MotionStyle): void {
    const classes = ["lanstage-fx", ...kinds.map((k) => `lanstage-fx--${k}`)];
    el.classList.remove(...classes);
    el.classList.add(...classes);
    setTimeout(() => {
      el.classList.remove(...classes);
    }, ms * SPEED[style.speed]);
  }

  private layer(box: Element, kind: string, ms: number, style: MotionStyle): HTMLElement {
    const span = box.ownerDocument.createElement("span");
    span.className = `lanstage-fx-layer lanstage-fx-layer--${kind}`;
    span.setAttribute("aria-hidden", "true");
    box.append(span);
    setTimeout(() => {
      span.remove();
    }, ms * SPEED[style.speed]);
    return span;
  }
}

const part = (p: string): string => `lanstage-spotlight--${p}`;
const TRACE = "lanstage-fx-layer--trace";

/** The tracing border's layer in the box, on or off: a ring along its edge, its light turning. */
function traceOn(box: Element, on: boolean): void {
  const layer = box.querySelector(`:scope > .${TRACE}`);
  if (!on) {
    layer?.remove();
    return;
  }
  if (layer !== null) return;
  const span = box.ownerDocument.createElement("span");
  span.className = `lanstage-fx-layer ${TRACE}`;
  span.setAttribute("aria-hidden", "true");
  span.append(box.ownerDocument.createElement("i"));
  box.append(span);
}

/**
 * How far the ring burst scales, so each side of the box's ring moves out by the same distance:
 * nine tenths of the gap between the boxes, never over a neighbour.
 */
function spread(ring: HTMLElement, box: Element): void {
  const b = box.getBoundingClientRect();
  const grid = box.parentElement?.parentElement;
  const gap = grid == null ? 0 : parseFloat(getComputedStyle(grid).columnGap) || 0;
  if (b.width <= 0 || b.height <= 0 || gap <= 0) return;
  ring.style.setProperty("--lanstage-burst-x", String(1 + (1.8 * gap) / b.width));
  ring.style.setProperty("--lanstage-burst-y", String(1 + (1.8 * gap) / b.height));
}

/** What the countdown's spotlight draws at a level: a steady outline at none and calm. */
export function spotlightParts(level: Level, style: MotionStyle): string[] {
  if (level === "none" || level === "calm") return ["outline"];
  const shown =
    style.spotlight === "glow_and_trace" ? ["glow", "trace"] : [style.spotlight as string];
  return level === "party" ? [...shown, "pop", "burst"] : shown;
}
