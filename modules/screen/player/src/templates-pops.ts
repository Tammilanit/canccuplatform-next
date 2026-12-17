/**
 * The default templates of #919's widgets (docs/design/widgets.md): a milestone's card, a new
 * photo popping over its box, and the "starts in" chip drawn inside another box (box-chip.ts).
 * They read only the fields contracts/screen.md documents for each type.
 */
import type { TreeNode } from "./tree.js";
import { el, f, img, not, sec, t } from "./tree-build.js";
import { DRAIN, FX } from "./templates-window.js";

/**
 * A new photo as the frame draws it (#1184, r5-05): "Just in" over the box, the photo as a tilted
 * print in its white border with sparkles round it, the caption large and who sent it. The
 * `photo_pop` box and the wall's featured photo both draw it (pop-print.css).
 */
export const PRINT: TreeNode[] = [
  el("p", "pop-head", [el("span", "pop-chip", [t("Just in")]), el("span", "pop-title", [t("Photo wall")])]), // prettier-ignore
  el("div", "pop-print", [img("url", "image", [f("caption")])]),
  el("span", "pop-sparkles", [], { "aria-hidden": [t("true")] }),
  el("figcaption", "caption", [f("caption")]),
  sec("author_name", el("p", "pop-by", [t("sent by "), f("author_name")])),
];

export const POP_TEMPLATES: Readonly<Record<string, readonly TreeNode[]>> = {
  // The number big, what it counts under it; the look rolls it in and celebrates by level. Its
  // full screen (#1184, r5-03) adds the chip, the reached line, its bar, three facts and effects.
  milestone: [
    FX,
    // The rings rippling out behind the number (r5-03), full screen only.
    sec("full", el("span", "rings", [], { "aria-hidden": [t("true")] })),
    sec("full", el("p", "chip", [f("kicker")])),
    el("p", "kicker", [t("Milestone"), not("full", el("span", "kicker-note", [t("New record")]))]),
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
      el("span", "chip-label", [f("label"), t(" starts in")]),
      el("time", "chip-time", [], { datetime: [f("target_at")] }),
    ]),
  ],
};
