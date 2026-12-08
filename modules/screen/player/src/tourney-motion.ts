/**
 * The tournament's moments in motion (#948; sheet 24): the finalist intro deals one card at a
 * time, and the numbers a phase brings in (the season points, who is here) count up from 0. The
 * deal follows the server's clock, so every screen of a zone shows the same finalist; the
 * count-up is each screen's own, a second long, and none at the `none` level.
 */
/** Sheet 24, 5: "holds about 6 s per finalist". */
export const DEAL_MS = 6000;
const COUNT_MS = 1200;
const COUNT = ".canccu-widget__tourney-count";

/**
 * One card of each deck is on: the one the clock deals now, in the cards' order. The evening's
 * stories (#950, templates-show.ts) deal their spotlights, stats and moments the same way.
 */
export function dealFinalists(root: ParentNode, nowMs: number): void {
  const decks = ".canccu-widget__tourney-deck, .canccu-widget__show-deck";
  for (const deck of root.querySelectorAll<HTMLElement>(decks)) {
    const cards = [...deck.children] as HTMLElement[];
    const on = Math.floor(nowMs / DEAL_MS) % Math.max(1, cards.length);
    cards.forEach((card, i) => {
      const was = card.classList.contains("canccu-is-on");
      card.classList.toggle("canccu-is-on", i === on);
      // A card dealt away counts up again the next time it comes round.
      if (was && i !== on) for (const n of card.querySelectorAll<HTMLElement>(COUNT)) reset(n);
    });
  }
}

function reset(el: HTMLElement): void {
  const target = el.dataset.canccuCounted;
  if (target === undefined) return;
  el.textContent = target;
  delete el.dataset.canccuCounted;
}

/** Each number not counted yet counts up, once it shows (a card waits for its deal). */
export function countUps(root: ParentNode, still: boolean): void {
  for (const el of root.querySelectorAll<HTMLElement>(COUNT)) {
    if (el.dataset.canccuCounted !== undefined) continue;
    const card = el.closest(".canccu-widget__tourney-deal");
    if (card !== null && !card.classList.contains("canccu-is-on")) continue;
    const text = el.textContent;
    el.dataset.canccuCounted = text;
    const target = Number(text);
    if (still || text === "" || !Number.isInteger(target) || target <= 0) continue;
    const start = performance.now();
    const step = (at: number): void => {
      // The number it was given wins: a redraw or a reset since stops this count.
      if (!el.isConnected || el.dataset.canccuCounted !== text) return;
      const k = Math.min(1, Math.max(0, (at - start) / COUNT_MS));
      el.textContent = String(Math.round(target * (1 - (1 - k) ** 3)));
      if (k < 1) requestAnimationFrame(step);
    };
    el.textContent = "0";
    requestAnimationFrame(step);
  }
}
