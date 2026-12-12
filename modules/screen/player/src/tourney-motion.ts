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

/**
 * The live cycle's holds (06a–d, decision q5 A): now playing, the bracket, the race, the evening's
 * footage (q7), next up.
 */
const HOLDS: Record<string, number> = { now: 20_000, bracket: 15_000, race: 12_000, footage: 10_000, next: 8_000 }; // prettier-ignore
/** Three or more called matches: their frames of two take turns this long each (decision q4 A). */
export const FRAME_MS = 10_000;
const PAGE = "canccu-widget__tw-page--";

/**
 * One page of each live cycle is on: the one the server's clock plays now, so every screen of a
 * zone agrees, with the share of its hold gone for its footer's bar. The called matches' frames
 * take turns the same way.
 */
export function turnPages(root: ParentNode, nowMs: number): void {
  for (const cycle of root.querySelectorAll<HTMLElement>(".canccu-widget__tw-cycle")) {
    const pages = [...cycle.children] as HTMLElement[];
    const holds = pages.map((p) => {
      const kind = [...p.classList].find((c) => c.startsWith(PAGE))?.slice(PAGE.length) ?? "";
      return HOLDS[kind] ?? FRAME_MS;
    });
    const total = holds.reduce((a, b) => a + b, 0);
    let at = total === 0 ? 0 : nowMs % total;
    pages.forEach((page, i) => {
      const hold = holds[i] ?? FRAME_MS;
      const on = at >= 0 && at < hold;
      page.classList.toggle("canccu-is-on", on);
      if (on) page.style.setProperty("--canccu-tw-progress", String(at / hold));
      at -= hold;
    });
  }
  for (const frames of root.querySelectorAll<HTMLElement>(".canccu-widget__tw-frames")) {
    const all = [...frames.children];
    const on = Math.floor(nowMs / FRAME_MS) % Math.max(1, all.length);
    all.forEach((frame, i) => frame.classList.toggle("canccu-is-on", i === on));
  }
}
