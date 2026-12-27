/**
 * An announcement's beat (contracts/screen.md, Announcements by level, #780): its entrance, the
 * re-emphasis and the second beat of a full screen that stays alive, and the living details, all
 * counted from the claim's `starts_at` on the server clock, so every screen of a zone is in the
 * same beat and a reload lands in it; only the entrance of a card first shown late counts from
 * when the page showed it (FirstShown). Only classes and custom properties are set here; the
 * pictures are announce-motion.css's, at the motion level on `<body>` (motion.ts).
 */
import type { Level } from "./motion.js";
import { chipText } from "./widget.js";
import { say } from "./words.js";

export interface Beat {
  entering: boolean;
  reemphasis: boolean;
  secondBeat: boolean;
}

/** The entrance: the info card's 2 s glow, which outlasts Important's 1 s break-in. */
const ENTER_MS = 2000;
const BREAK_IN_MS = 1000;
const REEMPHASIS_EVERY_MS = 25_000;
const REEMPHASIS_MS = 1000;
const BEAT_EVERY_MS = 30_000;
const BEAT_FROM_MS = 12_000;
const BEAT_MS = 8000;
/** The most particles, at `party`; `lively` shows the first 14 (announce-motion.css). */
const PARTICLES = 26;

/** Where `nowMs` falls in the beat of a card that started at `startsAtMs`. Pure. */
export function beatAt(startsAtMs: number, nowMs: number): Beat {
  const t = nowMs - startsAtMs;
  // A device whose clock runs a little behind the start still enters, rather than wait unseen.
  if (!(t >= 0)) return { entering: !Number.isNaN(t), reemphasis: false, secondBeat: false };
  return {
    entering: t < ENTER_MS,
    reemphasis: t >= REEMPHASIS_EVERY_MS && t % REEMPHASIS_EVERY_MS < REEMPHASIS_MS,
    secondBeat: t % BEAT_EVERY_MS >= BEAT_FROM_MS && t % BEAT_EVERY_MS < BEAT_FROM_MS + BEAT_MS,
  };
}

/** "Posted just now", "Posted 3 min ago", "Posted 1 h 5 min ago". */
export function postedText(sinceMs: number): string {
  if (sinceMs < 60_000) return say("label.posted_now");
  const minutes = Math.floor(sinceMs / 60_000);
  return say("label.posted_ago", { left: chipText(minutes * 60_000) });
}

const LEVELS = ["info", "important", "urgent", "emergency"] as const;
const levelIn = (box: HTMLElement): string =>
  LEVELS.find((l) => box.querySelector(`.lanstage-widget__level--${l}`) !== null) ?? "info";

const MOVING = ["lanstage-ann--entering", "lanstage-ann--reemphasis", "lanstage-ann--second"];

/**
 * The seconds since `starts_at` when the box was first drawn: the endless motion's delay
 * (announce-motion.css). Set once per box, so a redraw in place keeps it (slots.ts, refillSlot);
 * set again, the running drift would jump ahead by the time the box was shown.
 */
export const ANN_SINCE = "--lanstage-ann-since";

/** A living full screen's clipped layer (keepAmbient); a redraw in place leaves it running. */
export const AMBIENT = "lanstage-widget__ambient";

/**
 * When the page first showed each claimed card, by claim id (#1587). A card that waited (under a
 * takeover, or for its box) came out past its first two seconds and just appeared: one a running
 * page first shows later enters then. One already up at the page's first tick, as after a reload,
 * counts from `starts_at` as before, so a reload replays nothing; nor does a card's return after a
 * later takeover. One per screen (screen.ts), so it starts empty with the page.
 */
export class FirstShown {
  private readonly shown = new Map<string, number>();
  private first: number | null = null;

  /** The page's tick at `nowMs`: the first one is the page's load. */
  tick(nowMs: number): void {
    this.first ??= nowMs;
  }

  /** Where the entrance of the card `id`, sent at `startsAt`, counts from. */
  enterFrom(id: string | undefined, startsAt: number, nowMs: number): number {
    if (id === undefined) return startsAt;
    // A clock that moves back counts an entry ahead of it from now (#1613): kept ahead, it would
    // hold the card at its entrance, and the screen dimmed, until the clock caught up.
    const seen = this.shown.get(id);
    // One up at load keeps that identity through the step back, or it would replay (#1644).
    if (seen !== undefined && seen === this.first) return startsAt;
    const shownAt = seen === undefined || seen > nowMs ? nowMs : seen;
    this.shown.set(id, shownAt);
    return shownAt === this.first ? startsAt : Math.max(startsAt, shownAt);
  }
}

/**
 * Brings every claimed announcement under `root` to `nowMs`. A redraw in place (an edit, or the
 * minute's new words) keeps the box and its `starts_at`, so nothing restarts: the entrance runs
 * only in its first two seconds, and the endless motion keeps the phase it was given.
 */
export function animateAnnouncements(
  root: HTMLElement,
  nowMs: number,
  level: Level,
  shown = new FirstShown(),
): void {
  let breakIn = false;
  shown.tick(nowMs);
  for (const box of root.querySelectorAll<HTMLElement>(
    ".lanstage-widget--announcement.lanstage-is-claim",
  )) {
    const startsAt = Date.parse(
      box.querySelector(".lanstage-widget__posted")?.getAttribute("datetime") ?? "",
    );
    if (Number.isNaN(startsAt)) continue;
    const enterAt = shown.enterFrom(box.dataset.lanstageClaim, startsAt, nowMs);
    tickDetails(box, startsAt, nowMs);
    const cardLevel = levelIn(box);
    const full = box.closest(".lanstage-region--_full") !== null;
    const alive = full && (cardLevel === "info" || cardLevel === "important") && level !== "none";
    box.classList.toggle("lanstage-ann--alive", alive);
    if (box.style.getPropertyValue(ANN_SINCE) === "")
      box.style.setProperty(ANN_SINCE, `${String((nowMs - startsAt) / 1000)}s`);
    keepAmbient(box, alive, level === "calm" ? 0 : PARTICLES, (nowMs - startsAt) / 1000);
    // At `none` nothing moves: no class starts a picture, and the second line stays shown.
    const beat = level === "none" ? null : beatAt(startsAt, nowMs);
    const on = [
      level !== "none" && beatAt(enterAt, nowMs).entering,
      alive && beat?.reemphasis === true,
      alive && beat?.secondBeat === true,
    ];
    MOVING.forEach((cls, i) => box.classList.toggle(cls, on[i] === true));
    const inBreak = on[0] === true && nowMs - enterAt < BREAK_IN_MS;
    if (inBreak && cardLevel === "important" && level !== "calm") breakIn = true;
  }
  // Important's break-in dims the rest of the screen for its second (announce-motion.css).
  if (breakIn) root.dataset.breakin = "";
  else delete root.dataset.breakin;
}

/** "Posted …" as words, kept current at every motion level. */
function tickDetails(box: HTMLElement, startsAt: number, nowMs: number): void {
  const posted = box.querySelector(".lanstage-widget__posted");
  const words = postedText(Math.max(0, nowMs - startsAt));
  if (posted !== null && posted.textContent !== words) posted.textContent = words;
}

/**
 * The clipped layer of a living full screen: its drifting ground (announce-motion.css) and its
 * soft particles, CSS-drawn (no canvas). Each particle is given the phase it has at `sinceS`, so
 * ones drawn again (at a new motion level) carry on where the others are.
 */
function keepAmbient(box: HTMLElement, alive: boolean, particles: number, sinceS: number): void {
  const held = box.querySelector(`:scope > .${AMBIENT}`);
  if (held !== null && (!alive || held.childElementCount !== particles)) held.remove();
  else if (held !== null) return;
  if (!alive) return;
  const layer = document.createElement("div");
  layer.className = AMBIENT;
  layer.setAttribute("aria-hidden", "true");
  for (let i = 0; i < particles; i += 1) {
    const p = document.createElement("i");
    p.style.setProperty("--i", String(i));
    p.style.animationDelay = `${String(-(sinceS + i * 1.7))}s`;
    layer.append(p);
  }
  box.prepend(layer);
}
