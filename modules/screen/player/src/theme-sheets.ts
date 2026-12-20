/**
 * The look's two sheets in `<head>` (the theme's tokens and its CSS), taken only from the state
 * (L3): the player never calls theming. A new sheet goes in beside the one it replaces, and the
 * old one leaves once the new one has loaded (#900 C): swapped at once, the screen drew a moment
 * with no look at all, the boxes were measured then (fit.ts), and the Studio's preview was told
 * it was drawn before the draft's look had arrived.
 */
import { restyled } from "./fit.js";

/** How long a sheet may take before the old one goes anyway; a preview's answer has one deadline for all (virtual.ts). */
export const SHEET_WAIT_MS = 5000;

/** A sheet still loading, until it swaps: a second post naming it waits for it too. */
const loading = new WeakMap<HTMLLinkElement, Promise<void>>();

/** Resolves once every new sheet has loaded, failed or outwaited `SHEET_WAIT_MS`. */
export function setThemeSheets(theme: {
  tokens_css_url: string | null;
  css_url: string | null;
}): Promise<void> {
  const head = document.head;
  const waits: Promise<void>[] = [];
  for (const [slot, href] of [
    ["tokens", theme.tokens_css_url],
    ["css", theme.css_url],
  ] as const) {
    // More than one while a new sheet loads: the last is the newest.
    const olds = [...head.querySelectorAll<HTMLLinkElement>(`link[data-theme="${slot}"]`)];
    // Same-origin paths only: `//host/x.css` would be another host's file.
    if (href === null || !/^\/(?!\/)/.test(href)) {
      for (const old of olds) old.remove();
      continue;
    }
    const last = olds.at(-1);
    if (last?.getAttribute("href") === href) {
      const pending = loading.get(last);
      if (pending !== undefined) waits.push(pending);
      continue;
    }
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = href;
    link.dataset.theme = slot;
    // Right after the sheet it replaces, so the tokens still come before the theme's CSS.
    if (last === undefined) head.append(link);
    else last.after(link);
    const swapped = new Promise<void>((resolve) => {
      let done = false;
      const swap = (): void => {
        if (done) return;
        done = true;
        loading.delete(link);
        clearTimeout(timer);
        for (const old of olds) old.remove();
        // The boxes are measured again under the new look (fit.ts).
        restyled();
        resolve();
      };
      const timer = setTimeout(swap, SHEET_WAIT_MS);
      link.addEventListener("load", swap, { once: true });
      link.addEventListener("error", swap, { once: true });
    });
    loading.set(link, swapped);
    waits.push(swapped);
  }
  return Promise.all(waits).then(() => undefined);
}

/** The look's fonts loaded, or at most `SHEET_WAIT_MS` on: a font that never comes holds no one. */
export function fontsSettled(doc: Document = document): Promise<void> {
  const fonts = (doc as { fonts?: { ready?: Promise<unknown> } }).fonts;
  if (fonts?.ready === undefined) return Promise.resolve();
  return Promise.race([
    fonts.ready.then(() => undefined),
    new Promise<void>((resolve) => setTimeout(resolve, SHEET_WAIT_MS)),
  ]);
}
