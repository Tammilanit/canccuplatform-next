/**
 * Two slots, load then fade (plan S7, ported from the legacy scene transition): the incoming
 * widget waits, unseen, for its images, then fades in over the outgoing one, which leaves once
 * the fade is done; at `none` too, by opacity alone (#787 D5). Only an emptied box swaps at once.
 * The fade's length is the level's, scaled by the zone's smoothness (smoothness.ts), so the CSS
 * transition and the outgoing widget's removal end together. The cards crossfade, their content
 * goes out then in (#977): the outgoing's over the fade's first half, the incoming's over its
 * second, so no frame shows two widgets' text over each other (a countdown through the coming
 * hours on the Pulse rail), and the box keeps its ground meanwhile.
 */
import { AMBIENT, ANN_SINCE } from "./announce-motion.js";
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
  // Content waits for the outgoing's to leave, unless nothing leaves (a first draw).
  const leaving = [...region.children].some((c) => c.classList.contains("canccu-widget"));
  if (leaving && !cut) incoming.classList.add("canccu-slot--hold");
  region.style.setProperty("--canccu-half-fade", `${String(fadeMs / 2)}ms`);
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
    if (incoming.classList.contains("canccu-slot--hold")) {
      setTimeout(() => {
        incoming.classList.replace("canccu-slot--hold", "canccu-slot--show");
        setTimeout(() => {
          incoming.classList.remove("canccu-slot--show");
        }, fadeMs / 2);
      }, fadeMs / 2);
    }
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

/**
 * New data for the widget shown now (screen.ts, a redraw in place, no fade): the slot takes the
 * fresh widget's content and exactly its attributes, so it ends as a fresh draw would. The
 * after-draw passes mark the box they fitted (a fit's key and page, the rows' fold and growth,
 * the header's chips and centre line, the shape marks); a mark kept from the last data held the
 * box in that data's fit (#1136). Copying the fresh widget's attributes drops every mark, also a
 * new pass's, with no list to keep. Kept, as they are the claim's time and not the data's fit: a
 * fade still under way (`canccu-slot--in`, `--hold`, `--show`, enterSlot), or it pops in; and an
 * announcement's motion (announce-motion.ts): its phase (ANN_SINCE), its beat's classes and its
 * ambient layer, left in the box. A class dropped for a moment, or the layer drawn again, starts
 * its CSS animation over: the entrance plays again, the drift and the breath jump back. The tick
 * that follows each draw puts back the screen's own marks (active, stale, the spotlight), sets the
 * beat for the new words and runs every pass.
 */
export function refillSlot(slot: HTMLElement, fresh: HTMLElement): void {
  const kept = [...slot.classList].filter(
    (c) => c.startsWith("canccu-slot--") || c.startsWith("canccu-ann--"),
  );
  const since = slot.style.getPropertyValue(ANN_SINCE);
  const ambient = slot.querySelector(`:scope > .${AMBIENT}`);
  // On the fresh widget first, so the slot's class and style are each set once, never without them.
  fresh.classList.add("canccu-is-active", ...kept);
  if (since !== "") fresh.style.setProperty(ANN_SINCE, since);
  for (const child of [...slot.childNodes]) if (child !== ambient) child.remove();
  slot.append(...fresh.childNodes);
  for (const name of slot.getAttributeNames())
    if (!fresh.hasAttribute(name)) slot.removeAttribute(name);
  for (const name of fresh.getAttributeNames())
    slot.setAttribute(name, fresh.getAttribute(name) ?? "");
}
