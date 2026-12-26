/**
 * The markup that the organiser pages' undo bar and in-page question (#1603, `undo.js`) read.
 * lanstage_kit.ui_undo writes the same, held equal by test/undo-cases.json.
 */
import { Html, attrs, html } from "./html.js";

/** The parts of an in-page question, in the order it shows them (confirm-390.png). */
export interface Ask {
  title: string;
  /** What follows from it. */
  follows: string;
  /** What is lost; ends "This can't be undone." */
  loss: string;
  /** The button that does it: says what it does ("Delete the café"). */
  act: string;
  keep?: string;
}

/** A form or a submit button that asks on the page first. */
export function askAttrs(a: Ask): Record<string, string | true> {
  return {
    "data-lanstage-ask": true,
    "data-ask-title": a.title,
    "data-ask-follows": a.follows,
    "data-ask-loss": a.loss,
    "data-ask-act": a.act,
    "data-ask-keep": a.keep ?? "Keep it",
  };
}

/**
 * A form or a submit button whose request waits 10 s with Undo. `hide`: a selector of what the
 * page hides meanwhile (the item's row, its sheet); `next`: the page to go to once the request
 * went out (the gone thing's own page).
 */
export function undoAttrs(
  text: string,
  hide?: string,
  next?: string,
): Record<string, string | true | undefined> {
  return {
    "data-lanstage-undo": true,
    "data-undo-text": text,
    "data-undo-hide": hide,
    "data-undo-next": next,
  };
}

/**
 * A way back after a change made at once, drawn by the page the change redirected to: Undo
 * sends `method` to `url`. `strip`: the address parameter that drew it, dropped so a reload draws
 * no bar; `reload`: the page is drawn again after the undo.
 */
export function undoBar(o: {
  text: string;
  url: string;
  method?: string;
  strip?: string;
  reload?: boolean;
}): Html {
  return html`<div${attrs({ hidden: true, "data-lanstage-undo-bar": true, "data-undo-back": o.url, "data-undo-method": o.method ?? "POST", "data-undo-strip": o.strip, "data-undo-reload": o.reload })}>${o.text}</div>`;
}
