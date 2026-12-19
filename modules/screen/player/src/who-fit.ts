/**
 * Who plays on Playing now's banners (#1088, the product owner's fix-round comment): a nick is
 * never cut. Where the line has no room for the first two nicks whole, it shows its folded form
 * instead, the first nick and "+N" (playing-people.ts, `folded`; "Kestrel +3", not
 * "Kestrel, Ve… +2"). Only a first nick too wide for the line by itself still ends in "…". A
 * theme's own template without the folded form keeps its line as drawn.
 */
import { measureEpoch } from "./fit.js";

const WHO = ".lanstage-widget--now_playing .lanstage-widget__who";
const FOLDED = "data-who-folded";

const cut = (el: HTMLElement | null): boolean => el !== null && el.scrollWidth > el.clientWidth + 1;

export function fitWho(root: ParentNode): void {
  for (const who of root.querySelectorAll<HTMLElement>(WHO)) {
    if (who.querySelector(":scope > .lanstage-widget__who-folded") === null) continue;
    // A folded-away row (rows-fit.ts) is fitted when it shows again.
    if (who.getClientRects().length === 0) continue;
    const key = `${String(who.clientWidth)}:${measureEpoch()}`;
    if (who.dataset.whoFit === key) continue;
    who.removeAttribute(FOLDED);
    if (cut(who.querySelector(":scope > .lanstage-widget__nicks"))) who.setAttribute(FOLDED, "");
    who.dataset.whoFit = key;
  }
}
