/**
 * The default templates of #919's widgets (docs/design/widgets.md): a milestone's card, a new
 * photo popping over its box, and the "starts in" chip drawn inside another box (box-chip.ts).
 * They read only the fields contracts/screen.md documents for each type.
 */
import type { TreeNode } from "./tree.js";
import { el, f, img, not, sec, t, w } from "./tree-build.js";
import { DRAIN, FX } from "./templates-window.js";

/**
 * A new photo as the frame draws it (#1184, r5-05): "Just in" over the box, the photo as a tilted
 * print in its white border with sparkles round it, the caption large and who sent it. The
 * `photo_pop` box and the wall's featured photo both draw it (pop-print.css).
 */
export const PRINT: TreeNode[] = [
  el("p", "pop-head", [el("span", "pop-chip", [w("pop.just_in")]), el("span", "pop-title", [w("pop.photo_wall")])]), // prettier-ignore
  el("div", "pop-print", [img("url", "image", [f("caption")])]),
  el("span", "pop-sparkles", [], { "aria-hidden": [t("true")] }),
  el("figcaption", "caption", [f("caption")]),
  sec("author_name", el("p", "pop-by", [w("pop.sent_by"), t(" "), f("author_name")])),
];

export const POP_TEMPLATES: Readonly<Record<string, readonly TreeNode[]>> = {
  // The number big, what it counts under it; the look rolls it in and celebrates by level. Its
  // full screen (#1184, r5-03) adds the chip, its clock, the reached line, its bar, three facts
  // and effects.
  milestone: [
    FX,
    // The rings rippling out behind the number (r5-03), full screen only.
    sec("full", el("span", "rings", [], { "aria-hidden": [t("true")] })),
    // Its own date and clock top right, as the header it covers draws them (#1240): the player
    // fills them from the device's clock (widget.ts, liveView).
    sec("head_clock", el("p", "milestone-clock", [el("span", "milestone-clock-date", [f("date")]), el("span", "milestone-clock-time", [f("time")])])), // prettier-ignore
    // The head: full screen the "New record" chip before the word, in its box the word at the
    // box's start and "New record" at its end (r5-03, r5-04).
    el("p", "kicker", [sec("full", el("span", "chip", [f("kicker")])), w("pop.milestone"), not("full", el("span", "kicker-note", [w("pop.new_record")]))]), // prettier-ignore
    el("p", "big", [f("value_text")]),
    not("full", el("p", "label", [f("label")]), sec("reached_text", el("p", "reached", [f("reached_text")]))), // prettier-ignore
    sec("full", el("p", "label", [f("label")]), el("p", "reached", [f("reached_text")])),
    DRAIN,
    el("ul", "tiles", [sec("full", sec("tiles", el("li", null, [el("strong", null, [f("value")]), el("span", null, [f("label")])])))]), // prettier-ignore
  ],
  // The print over the whole box, its caption typing in (pops.css, pop-print.css).
  photo_pop: [el("figure", "photo", PRINT)],
  // The time left in words, filled on the device (widget.ts, fillCountdowns), also offline.
  next_chip: [
    el("p", "chip", [
      el("span", "chip-label", [f("label"), t(" "), w("pop.starts_in")]),
      el("time", "chip-time", [], { datetime: [f("target_at")] }),
    ]),
  ],
};
