/**
 * An announcement's beat (contracts/screen.md, Announcements by level, #780): its entrance, the
 * re-emphasis and the second beat of a full screen that stays alive, and the living details, all
 * counted from the claim's `starts_at` on the server clock, so every screen of a zone is in the
 * same beat and a reload lands in it. Only classes and custom properties are set here; the
 * pictures are announce-motion.css's, at the motion level on `<body>` (motion.ts).
 */
import type { Level } from "./motion.js";
import { holdGlide, setGlide } from "./glide.js";
import { chipText } from "./widget.js";

export interface Beat {
  entering: boolean;
  reemphasis: boolean;
  secondBeat: boolean;
}

/** The entrance's 1 s break-in, and the info card's 2 s glow, which outlasts it. */
const ENTER_MS = 2000;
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
  if (sinceMs < 60_000) return "Posted just now";
  const minutes = Math.floor(sinceMs / 60_000);
  if (minutes < 60) return `Posted ${String(minutes)} min ago`;
  return `Posted ${chipText(minutes * 60_000)} ago`;
}

const LEVELS = ["info", "important", "urgent", "emergency"] as const;
const levelIn = (box: HTMLElement): string =>
  LEVELS.find((l) => box.querySelector(`.canccu-widget__level--${l}`) !== null) ?? "info";

const MOVING = ["canccu-ann--entering", "canccu-ann--reemphasis", "canccu-ann--second"];

/**
 * The seconds since `starts_at` when the box was first drawn: the endless motion's delay
 * (announce-motion.css). Set once per box, so a redraw in place keeps it (slots.ts, refillSlot);
 * set again, the running drift would jump ahead by the time the box was shown.
 */
export const ANN_SINCE = "--canccu-ann-since";

/** A living full screen's clipped layer (keepAmbient); a redraw in place leaves it running. */
export const AMBIENT = "canccu-widget__ambient";

/**
 * Brings every claimed announcement under `root` to `nowMs`. A redraw in place (an edit, or the
 * minute's new words) keeps the box and its `starts_at`, so nothing restarts: the entrance runs
 * only in its first two seconds, and the endless motion keeps the phase it was given.
 */
export function animateAnnouncements(root: HTMLElement, nowMs: number, level: Level): void {
  let breakIn = false;
  for (const box of root.querySelectorAll<HTMLElement>(
    ".canccu-widget--announcement.canccu-is-claim",
  )) {
    const startsAt = Date.parse(
      box.querySelector(".canccu-widget__posted")?.getAttribute("datetime") ?? "",
    );
    if (Number.isNaN(startsAt)) continue;
    tickDetails(box, startsAt, nowMs);
    const cardLevel = levelIn(box);
    const full = box.closest(".canccu-region--_full") !== null;
    const alive = full && (cardLevel === "info" || cardLevel === "important") && level !== "none";
    box.classList.toggle("canccu-ann--alive", alive);
    if (box.style.getPropertyValue(ANN_SINCE) === "")
      box.style.setProperty(ANN_SINCE, `${String((nowMs - startsAt) / 1000)}s`);
    keepAmbient(box, alive, level === "calm" ? 0 : PARTICLES, (nowMs - startsAt) / 1000);
    // At `none` nothing moves: no class starts a picture, and the second line stays shown.
    const beat = level === "none" ? null : beatAt(startsAt, nowMs);
    const on = [
      beat?.entering === true,
      alive && beat?.reemphasis === true,
      alive && beat?.secondBeat === true,
    ];
    MOVING.forEach((cls, i) => box.classList.toggle(cls, on[i] === true));
    if (on[0] === true && cardLevel === "important" && level !== "calm") breakIn = true;
  }
  // Important's break-in dims the rest of the screen for its second (announce-motion.css).
  if (breakIn) root.dataset.breakin = "";
  else delete root.dataset.breakin;
}

/** "Posted …" and the time left, as words and as the bar's share, at every motion level. */
function tickDetails(box: HTMLElement, startsAt: number, nowMs: number): void {
  const posted = box.querySelector(".canccu-widget__posted");
  const words = postedText(Math.max(0, nowMs - startsAt));
  if (posted !== null && posted.textContent !== words) posted.textContent = words;
  const left = box.querySelector<HTMLElement>(".canccu-widget__left");
  const ends = Date.parse(left?.getAttribute("datetime") ?? "");
  if (left === null || Number.isNaN(ends)) return;
  const bar = left.parentElement;
  // The share left glides down to the end (glide.ts, #922); a card with no time to run is out.
  if (bar !== null && ends > startsAt)
    setGlide(bar, "--canccu-left", startsAt, ends, nowMs, "left");
  else if (bar !== null) holdGlide(bar, "--canccu-left", 0);
  const text = nowMs >= ends ? "Ending" : `${chipText(ends - nowMs)} left`;
  if (left.textContent !== text) left.textContent = text;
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
