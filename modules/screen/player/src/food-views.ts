/**
 * The food box's two views in the hero (#1183, the product owner on clip 27): the order's info,
 * then "Join the order" with its QR, so the QR never covers "Order closes at …". A storyboard's
 * step shows the info for its first half and the QR for its second (its times on the box,
 * screen.ts); a box that is no step turns them every VIEW_MS by the server's clock, so every
 * screen of a zone shows the same one. The look is food.css's.
 */
import { pageMs } from "./times.js";

/** As a list's page, at the event's pace (times.ts). */
const VIEW_MS = 8000;
const JOIN = "lanstage-food--join";

export function turnFoodViews(root: ParentNode, nowMs: number): void {
  const boxes = root.querySelectorAll<HTMLElement>(
    '.lanstage-region[data-role="hero"] > .lanstage-widget--food_status',
  );
  for (const box of boxes) {
    if (box.querySelector(":scope > .lanstage-widget__join") === null) {
      box.classList.remove(JOIN);
      continue;
    }
    const from = Number(box.dataset.lanstageStepFrom);
    const until = Number(box.dataset.lanstageStepUntil);
    // Past its step's end (the last step, its claim outlasting it), the box turns as one that is
    // no step, never left on the QR.
    const join =
      Number.isFinite(from) && Number.isFinite(until) && until > from && nowMs < until
        ? nowMs >= from + (until - from) / 2
        : Math.floor(nowMs / pageMs(VIEW_MS)) % 2 === 1;
    box.classList.toggle(JOIN, join);
  }
}
