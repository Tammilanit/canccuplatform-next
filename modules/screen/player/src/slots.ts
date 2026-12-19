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
import { CUE_VARS } from "./cues.js";
import { whenReady } from "./media.js";
import { patchChildren } from "./patch-tree.js";
import { noteRows } from "./row-slide.js";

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
  incoming.classList.add("lanstage-slot--in");
  // Content waits for the outgoing's to leave, unless nothing leaves (a first draw).
  const leaving = [...region.children].some((c) => c.classList.contains("lanstage-widget"));
  if (leaving && !cut) incoming.classList.add("lanstage-slot--hold");
  region.style.setProperty("--lanstage-half-fade", `${String(fadeMs / 2)}ms`);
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
    incoming.classList.remove("lanstage-slot--in");
    if (incoming.classList.contains("lanstage-slot--hold")) {
      setTimeout(() => {
        incoming.classList.replace("lanstage-slot--hold", "lanstage-slot--show");
        setTimeout(() => {
          incoming.classList.remove("lanstage-slot--show");
        }, fadeMs / 2);
      }, fadeMs / 2);
    }
    for (const old of [...region.children]) {
      // Only widgets leave: the marks and the slideshow's band (lower-third.ts) are the box's.
      if (old === incoming || !(old instanceof HTMLElement)) continue;
      if (!old.classList.contains("lanstage-widget")) continue;
      if (cut) {
        old.remove();
        continue;
      }
      old.classList.remove("lanstage-is-active");
      old.classList.add("lanstage-slot--out");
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
 * fade still under way (`lanstage-slot--in`, `--hold`, `--show`, enterSlot), or it pops in; an
 * announcement's motion (announce-motion.ts): its phase (ANN_SINCE), its beat's classes and its
 * ambient layer, left in the box; the cue's picture (cues.ts), and the countdown's spotlight and
 * the motion's layers, its tracing border with them (motion.ts), left after the content. A class dropped for a moment, or the layer drawn again, starts its CSS animation
 * over: the entrance plays again, the drift and the breath jump back, the spotlight pops again.
 * The tournament's stage and a milestone are patched rather than refilled (patch-tree.ts,
 * PATCHED): their parts that stay keep their motion, so an update moves only what changed (#1183).
 * The rows' places are noted first, so a row that changes place slides there (row-slide.ts). The
 * tick that follows each draw puts back the screen's own marks (active, stale), sets the beat for the new words and runs
 * every pass.
 */
export function refillSlot(slot: HTMLElement, fresh: HTMLElement): void {
  const kept = [...slot.classList].filter((c) => KEPT.some((k) => c.startsWith(k)));
  const style = [ANN_SINCE, ...CUE_VARS].map((v) => [v, slot.style.getPropertyValue(v)] as const);
  const cue = slot.dataset.lanstageCue;
  const ambient = slot.querySelector(`:scope > .${AMBIENT}`);
  const layers = [...slot.querySelectorAll(":scope > .lanstage-fx-layer")];
  noteRows(slot);
  // On the fresh widget first, so the slot's class and style are each set once, never without them.
  fresh.classList.add("lanstage-is-active", ...kept);
  for (const [v, value] of style) if (value !== "") fresh.style.setProperty(v, value);
  if (cue !== undefined) fresh.dataset.lanstageCue = cue;
  if (PATCHED.some((c) => fresh.classList.contains(c) && slot.classList.contains(c))) {
    patchChildren(slot, fresh);
  } else {
    for (const child of [...slot.childNodes])
      if (child !== ambient && !layers.includes(child as Element)) child.remove();
    for (const child of [...fresh.childNodes]) slot.insertBefore(child, layers[0] ?? null);
  }
  for (const name of slot.getAttributeNames())
    if (!fresh.hasAttribute(name)) slot.removeAttribute(name);
  for (const name of fresh.getAttributeNames())
    slot.setAttribute(name, fresh.getAttribute(name) ?? "");
}

/**
 * Widgets patched rather than refilled (refillSlot): the tournament's stage (#1183), and a
 * milestone, whose full screen's own clock changes its view each minute: a refill would roll its
 * number in again and start its rings over mid-hold. A new mark is a new thing (widget.ts,
 * identity), so it still fades in and rolls anew.
 */
const PATCHED = ["lanstage-widget--tournament", "lanstage-widget--milestone"];

/** The slot's classes a refill keeps, by prefix (refillSlot). */
const KEPT = ["lanstage-slot--", "lanstage-ann--", "lanstage-cue", "lanstage-spotlight"];
