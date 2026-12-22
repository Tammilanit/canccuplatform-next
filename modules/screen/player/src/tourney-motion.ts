/**
 * The tournament's moments in motion (#948; sheet 24): the finalist intro deals one card at a
 * time, and the numbers a phase brings in (the season points, who is here) count up from 0. The
 * deal starts with the deck, so every card holds its 10 s; the count-up is each screen's own, a
 * second long, and none at the `none` level.
 */
import { pageMs } from "./times.js";
/**
 * Each finalist card holds 10 s (#1183, the product owner; sheet 24, 5 had about 6 s), unless the
 * deck's class names the tournament's own dwell (#1184): `lanstage-widget__tourney-deck--15`.
 */
export const DEAL_MS = 10_000;
const DWELL = /\blanstage-widget__tourney-deck--(\d+)\b/;
const dwellOf = (deck: Element): number => {
  const s = Number(DWELL.exec(deck.className)?.[1]);
  return s >= 5 && s <= 60 ? s * 1000 : DEAL_MS;
};
const COUNT_MS = 1200;
const COUNT = ".lanstage-widget__tourney-count";

/**
 * When each finalist deck was first dealt on this screen. An update redraws the deck in place
 * (slots.ts, refillSlot), so its start holds until the phase is drawn anew.
 */
const dealt = new WeakMap<Element, number>();

/**
 * One card of each deck is on, in the cards' order. The finalist intro deals from when its deck
 * first showed, so the first card holds its whole 10 s too: counted from the clock's zero it got
 * what was left of its slot, about 5 s in the lead's clip 25 (#1183). The read gives the intro no
 * `phase.since` (contracts/tournament.md), and the zone's screens draw its first state alike, so
 * they deal together. The evening's stories (#950, templates-show.ts), redrawn whole at each
 * update, deal their spotlights, stats and moments by the clock.
 */
export function dealFinalists(root: ParentNode, nowMs: number): void {
  const decks = ".lanstage-widget__tourney-deck, .lanstage-widget__show-deck";
  for (const deck of root.querySelectorAll<HTMLElement>(decks)) {
    const cards = [...deck.children] as HTMLElement[];
    const finalists = deck.classList.contains("lanstage-widget__tourney-deck");
    if (finalists && !dealt.has(deck)) dealt.set(deck, nowMs);
    const from = finalists ? (dealt.get(deck) ?? 0) : 0;
    const step = finalists ? dwellOf(deck) : DEAL_MS;
    const on = Math.max(0, Math.floor((nowMs - from) / step)) % Math.max(1, cards.length);
    cards.forEach((card, i) => {
      const was = card.classList.contains("lanstage-is-on");
      card.classList.toggle("lanstage-is-on", i === on);
      // A card dealt away counts up again the next time it comes round.
      if (was && i !== on) for (const n of card.querySelectorAll<HTMLElement>(COUNT)) reset(n);
    });
  }
}

function reset(el: HTMLElement): void {
  const target = el.dataset.lanstageCounted;
  if (target === undefined) return;
  el.textContent = target;
  delete el.dataset.lanstageCounted;
}

/** Each number not counted yet counts up, once it shows (a card waits for its deal). */
export function countUps(root: ParentNode, still: boolean): void {
  for (const el of root.querySelectorAll<HTMLElement>(COUNT)) {
    if (el.dataset.lanstageCounted !== undefined) continue;
    const card = el.closest(".lanstage-widget__tourney-deal, .lanstage-widget__tr-frame");
    if (card !== null && !card.classList.contains("lanstage-is-on")) continue;
    const text = el.textContent;
    el.dataset.lanstageCounted = text;
    const target = Number(text);
    if (still || text === "" || !Number.isInteger(target) || target <= 0) continue;
    const start = performance.now();
    const step = (at: number): void => {
      // The number it was given wins: a redraw or a reset since stops this count.
      if (!el.isConnected || el.dataset.lanstageCounted !== text) return;
      const k = Math.min(1, Math.max(0, (at - start) / COUNT_MS));
      el.textContent = String(Math.round(target * (1 - (1 - k) ** 3)));
      if (k < 1) requestAnimationFrame(step);
    };
    el.textContent = "0";
    requestAnimationFrame(step);
  }
}

/**
 * The reveal's run of full frames (#1090): the one whose times hold the clock is on, so every
 * screen of a zone shows the same frame; before the first, the first, and after the last, the last
 * (the zone is built again then, src/compose/tourney.ts).
 */
export function turnFrames(root: ParentNode, nowMs: number): void {
  for (const seq of root.querySelectorAll<HTMLElement>(".lanstage-widget__tr-seq")) {
    const frames = [...seq.children] as HTMLElement[];
    const time = (frame: HTMLElement, c: string) => Date.parse(frame.querySelector(`time.lanstage-widget__tr-${c}`)?.getAttribute("datetime") ?? ""); // prettier-ignore
    let on = frames.findIndex((fr) => time(fr, "from") <= nowMs && nowMs < time(fr, "until"));
    if (on < 0) on = nowMs < time(frames[0] ?? seq, "from") ? 0 : frames.length - 1;
    frames.forEach((fr, i) => {
      const was = fr.classList.contains("lanstage-is-on");
      fr.classList.toggle("lanstage-is-on", i === on);
      // Its rows measure their slide again the next time it comes on (slideRows).
      if (i !== on) delete fr.dataset.lanstageSlid;
      // A frame counts its numbers up as it comes on.
      if (!was && i === on) for (const n of fr.querySelectorAll<HTMLElement>(COUNT)) reset(n);
    });
  }
}

const ROW = "lanstage-widget__tr-row";
const FROM = `${ROW}--from-`;

/** Where an element sits in the layout, transforms aside: a row mid-slide measures at rest. */
function restAt(el: HTMLElement): { x: number; y: number } {
  let [x, y, at]: [number, number, Element | null] = [0, 0, el];
  for (; at instanceof HTMLElement; at = at.offsetParent) [x, y] = [x + at.offsetLeft, y + at.offsetTop]; // prettier-ignore
  return { x, y };
}

/**
 * The standings frame's rows slide from the old order to the new (#1090, r3-08s4: "rows sliding
 * from the old order to the new"): each moved row is given, in the frame's own units, how far its
 * row in the old order (`tr-row--from-3`, compose) lies from its own, and the look slides it from
 * there to rest (tourney-reveal-board.css, none at the `none` motion level). Measured once per
 * frame on, after the fits; the rows may sit in two or three columns, so a move can cross them.
 */
export function slideRows(root: ParentNode, again = true): void {
  const frames = root.querySelectorAll<HTMLElement>(".lanstage-widget__tr-frame.lanstage-is-on:not([data-lanstage-slid])"); // prettier-ignore
  let later = false;
  for (const frame of frames) {
    const rows = [...frame.querySelectorAll<HTMLElement>(`.${ROW}`)];
    // Not laid out yet (a screen's first draw is measured before its root is on the page).
    if (!frame.isConnected || rows.every((r) => r.offsetWidth === 0)) {
      later = rows.length > 0;
      continue;
    }
    frame.dataset.lanstageSlid = "";
    const at = rows.map(restAt);
    const last = rows.at(-1);
    const below = Math.max(...at.map((p) => p.y)) + (last?.offsetHeight ?? 0);
    rows.forEach((row, i) => {
      const from = [...row.classList].find((c) => c.startsWith(FROM))?.slice(FROM.length);
      if (from === undefined) return;
      const here = at[i] ?? { x: 0, y: 0 };
      const there = from === "below" ? { x: here.x, y: below } : at[Number(from)];
      if (there === undefined) return;
      row.style.setProperty("--lanstage-tr-dx", `${String(there.x - here.x)}px`);
      row.style.setProperty("--lanstage-tr-dy", `${String(there.y - here.y)}px`);
    });
  }
  // Once more on the next frame, before it paints: the slide waits 700 ms, so it starts right.
  if (later && again)
    requestAnimationFrame(() => {
      slideRows(root, false);
    });
}

/**
 * The live cycle's holds (06a–d, decision q5 A): now playing, the bracket, the race, the evening's
 * footage (q7), next up; at the event's page pace (`holdsOf`).
 */
const HOLDS: Record<string, number> = { now: 20_000, bracket: 15_000, race: 12_000, footage: 10_000, next: 8_000, recap: 20_000, standings: 15_000, "standings-wide": 20_000 }; // prettier-ignore
/** Three or more called matches: their frames of two take turns this long each (decision q4 A). */
export const FRAME_MS = 10_000;
const PAGE = "lanstage-widget__tw-page--";
/** The tournament's footage slot for the live cycle (contracts/tournament.md, `live`'s `footage`). */
const LIVE_SLOT_MS = 90_000;

/**
 * The cycle's holds at the event's page pace (times.ts). With a footage page, a slower pace stops
 * where one round and the footage's hold still fit in a slot: a slot whose first turn did not fit
 * would never show its item (`shows`). The cap never shortens today's holds.
 */
function holdsOf(pages: HTMLElement[]): number[] {
  const base = pages.map((p) => {
    const kind = [...p.classList].find((c) => c.startsWith(PAGE))?.slice(PAGE.length) ?? "";
    return HOLDS[kind] ?? FRAME_MS;
  });
  const f = pages.findIndex((p) => p.classList.contains(`${PAGE}footage`));
  const k = pageMs(1);
  if (f < 0) return base.map((h) => h * k);
  const fit = LIVE_SLOT_MS / (base.reduce((a, b) => a + b, 0) + (base[f] ?? 0));
  return base.map((h) => h * Math.min(k, Math.max(1, fit)));
}

/**
 * The footage page's turn starting at `turn` shows its item: the first turn wholly inside the
 * item's slot (the read's live slot outlasts a round and the hold, footage-feed.ts), so each
 * slot's item shows once, in full, on every screen alike.
 */
function shows(page: HTMLElement | undefined, turn: number, hold: number, round: number): boolean {
  const time = (c: string) => Date.parse(page?.querySelector(`time.lanstage-widget__tw-shot-${c}`)?.getAttribute("datetime") ?? ""); // prettier-ignore
  const [since, until] = [time("since"), time("until")];
  return turn >= since && turn + hold <= until && turn - round < since;
}

/**
 * One page of each live cycle is on: the one the server's clock plays now, so every screen of a
 * zone agrees, with the share of its hold gone for its footer's bar. The called matches' frames
 * take turns the same way. A cycle after a `time.tw-cycle-from` turns from that time (the reveal's
 * pages from its run's end), else from the clock's zero.
 */
export function turnPages(root: ParentNode, nowMs: number): void {
  for (const cycle of root.querySelectorAll<HTMLElement>(".lanstage-widget__tw-cycle")) {
    const pages = [...cycle.children] as HTMLElement[];
    const holds = holdsOf(pages);
    const total = holds.reduce((a, b) => a + b, 0);
    const mark = cycle.previousElementSibling;
    const from = mark?.matches("time.lanstage-widget__tw-cycle-from") ? Date.parse(mark.getAttribute("datetime") ?? "") : NaN; // prettier-ignore
    const clock = nowMs - (Number.isFinite(from) ? from : 0);
    const at = total === 0 ? 0 : ((clock % total) + total) % total;
    const starts = holds.map((_, i) => holds.slice(0, i).reduce((a, b) => a + b, 0));
    // The footage's turn stays in the cycle while footage rotates (compose, tourney-phase.ts), so
    // the round's length never changes with the slot. A turn with no item of its own goes to the
    // page after it, which starts early and holds on.
    const f = pages.findIndex((p) => p.classList.contains(`${PAGE}footage`));
    const g = (f + 1) % pages.length;
    const fs = starts[f] ?? 0;
    const sinceTurn = (((at - fs) % total) + total) % total;
    const given = f >= 0 && g !== f && !shows(pages[f], nowMs - sinceTurn, holds[f] ?? 0, total);
    pages.forEach((page, i) => {
      const len = (holds[i] ?? 0) + (given && i === g ? (holds[f] ?? 0) : 0);
      const gone = given && i === g ? sinceTurn : at - (starts[i] ?? 0);
      const on = !(given && i === f) && gone >= 0 && gone < len;
      page.classList.toggle("lanstage-is-on", on);
      if (on) page.style.setProperty("--lanstage-tw-progress", String(gone / len));
    });
  }
  for (const frames of root.querySelectorAll<HTMLElement>(".lanstage-widget__tw-frames")) {
    const all = [...frames.children];
    const on = Math.floor(nowMs / pageMs(FRAME_MS)) % Math.max(1, all.length);
    all.forEach((frame, i) => frame.classList.toggle("lanstage-is-on", i === on));
  }
}
