/**
 * Two slots, load then fade (plan S7, ported from the legacy scene transition): the incoming
 * widget waits, unseen, for its images, then fades in over the outgoing one, which leaves once
 * the fade is done; at `none` too, by opacity alone (#787 D5). Only an emptied box swaps at once.
 * The fade's length is the level's, scaled by the zone's smoothness (smoothness.ts), so the CSS
 * transition and the outgoing widget's removal end together.
 */
import { whenReady } from "./media.js";

/** How long a widget may wait for its images, video or page before it fades in anyway. */
export const READY_MS = 2000;

/** What of a drawn region the fade reads: its box, the slot shown now and its rotation marks. */
export interface Slots {
  el: HTMLElement;
  slot: HTMLElement | null;
  marks: HTMLElement | null;
}

export function enterSlot(
  drawn: Slots,
  incoming: HTMLElement | null,
  fadeMs: number,
  cut = false,
): void {
  const region = drawn.el;
  if (incoming === null) {
    region.replaceChildren();
    if (drawn.marks !== null) region.append(drawn.marks);
    return;
  }
  incoming.classList.add("canccu-slot--in");
  region.append(incoming);
  // Images, a video's first frame, a frame's page: each settles once it can be drawn or fails.
  const media = [...incoming.querySelectorAll("img, video, iframe")].map(whenReady);
  const ready = Promise.race([
    Promise.all(media),
    new Promise((resolve) => setTimeout(resolve, READY_MS)),
  ]);
  void ready.then(() => {
    // A later change took the region meanwhile: it fades from what is on screen, not this.
    if (drawn.slot !== incoming) return;
    incoming.getBoundingClientRect(); // Lay out the invisible start, so the fade runs from it.
    incoming.classList.remove("canccu-slot--in");
    for (const old of [...region.children]) {
      // Only widgets leave: the marks and the slideshow's band (lower-third.ts) are the box's.
      if (old === incoming || !(old instanceof HTMLElement)) continue;
      if (!old.classList.contains("canccu-widget")) continue;
      if (cut) {
        old.remove();
        continue;
      }
      old.classList.remove("canccu-is-active");
      old.classList.add("canccu-slot--out");
      setTimeout(() => {
        old.remove();
      }, fadeMs);
    }
  });
}
