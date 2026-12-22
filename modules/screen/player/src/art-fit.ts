/**
 * The player's choice of a game's art by the width it is drawn at (#1265; contracts/games.md,
 * Art, L3): a picture is used only where its drawn width, in device pixels, is at most 1.5 times
 * its own width, so nothing upscales a small picture into a blur; else the game's generated art
 * (game-art.ts). The hot game then shows its small icon at its real size beside the name
 * (hot-game.css, `data-art`). Chosen after each layout, so a box that grows or shrinks chooses again.
 */

import { isImageSrc } from "./tree.js";

/** The art order's limit (kit-ts `@lanstage/kit/art`, MAX_UPSCALE): the same rule as the server's. */
export const MAX_UPSCALE = 1.5;

export const fitsWidth = (own: number | null, drawn: number): boolean =>
  own !== null && Number.isFinite(own) && drawn <= own * MAX_UPSCALE;

/** Marks an art element for the choice: its picture, the picture's own width, the generated art. */
export function markArt(el: HTMLElement, own: string, width: unknown, fallback: string): void {
  el.dataset.artOwn = own;
  if (typeof width === "number") el.dataset.artWidth = String(width);
  el.dataset.artFallback = fallback;
}

/** The generated art's veil over a card (game-art.ts), where the card's own was the picture's. */
const GENERATED_VEIL = "0.72";

function show(el: HTMLElement, url: string, generated: boolean): void {
  if (el instanceof HTMLImageElement) {
    if (el.getAttribute("src") !== url) el.setAttribute("src", url);
  } else {
    el.style.backgroundImage = `url("${url.replace(/["\\]/g, "\\$&")}")`;
    if (generated) el.style.setProperty("--lanstage-card-veil", GENERATED_VEIL);
    else if (el.dataset.artVeil !== undefined) el.style.setProperty("--lanstage-card-veil", el.dataset.artVeil); // prettier-ignore
  }
  el.dataset.artChosen = generated ? "generated" : "picture";
  // A card's ground tells its widget, which shows the icon beside the name on generated art.
  if (el.classList.contains("lanstage-widget__art")) {
    const widget = el.closest<HTMLElement>(".lanstage-widget");
    if (widget !== null) widget.dataset.art = generated ? "generated" : "picture";
  }
}

export function fitArt(root: ParentNode): void {
  const dpr = (root instanceof Node ? root.ownerDocument?.defaultView : null)?.devicePixelRatio ?? 1; // prettier-ignore
  for (const el of root.querySelectorAll<HTMLElement>("[data-art-fallback]")) {
    // A folded-away row is chosen for when it shows again.
    if (el.getClientRects().length === 0) continue;
    const own = el.dataset.artWidth === undefined ? null : Number(el.dataset.artWidth);
    // The width at rest: the hot game's drift scales its ground up to 1.06 ×, and a rect that
    // counted it would flip a picture that just fits to the generated art and back at each redraw.
    // A picture the page may not load (another host) is never written in, as tree.ts leaves out
    // such a template `src`: the generated art stands instead.
    const fits = fitsWidth(own, el.offsetWidth * dpr) && isImageSrc(el.dataset.artOwn ?? "");
    const url = fits ? el.dataset.artOwn : el.dataset.artFallback;
    if (url !== undefined) show(el, url, !fits);
  }
}
