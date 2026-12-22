/**
 * The hot game's two views (#1265, the product owner's rule of 2026-12-13): in a box too small for
 * the facts and the "Follow it" QR together (hot-game.css), they take turns, each for a page of
 * the lists' time, on the server's clock, so every screen and mirror of a zone turns together.
 * A box with room for both draws them side by side and ignores the page.
 */
import { pageAt } from "./fit-cascade.js";
import { pageMs } from "./times.js";

/** At the event's page pace (times.ts). */
export const HOT_PAGE_MS = 10_000;

export function turnHot(root: ParentNode, now: number): void {
  const page = pageAt(now, pageMs(HOT_PAGE_MS), 2) === 0 ? "facts" : "follow";
  for (const el of root.querySelectorAll<HTMLElement>(".lanstage-widget--hot_game")) {
    // A hot game without a QR has one view only.
    const next = el.querySelector(".lanstage-widget__follow") === null ? "facts" : page;
    if (el.dataset.hotPage !== next) el.dataset.hotPage = next;
  }
}
