/**
 * The default templates of #919's widgets (docs/design/widgets.md): a milestone's card, a new
 * photo popping over its box, and the "starts in" chip drawn inside another box (box-chip.ts).
 * They read only the fields contracts/screen.md documents for each type.
 */
import type { TreeNode } from "./tree.js";
import { el, f, img, sec, t } from "./tree-build.js";

export const POP_TEMPLATES: Readonly<Record<string, readonly TreeNode[]>> = {
  // The number big, what it counts under it; the look rolls it in and celebrates by level.
  milestone: [
    el("p", "kicker", [t("Milestone")]),
    el("p", "big", [f("value_text")]),
    el("p", "label", [f("label")]),
  ],
  // The photo over the whole box, its caption typing in (pops.css).
  photo_pop: [
    el("p", "kicker", [t("Just in")]),
    el("figure", "photo", [
      img("url", "image", [f("caption")]),
      el("figcaption", "caption", [f("caption"), sec("author_name", t(" · "), f("author_name"))]),
    ]),
  ],
  // The time left in words, filled on the device (widget.ts, fillCountdowns), also offline.
  next_chip: [
    el("p", "chip", [
      el("span", "chip-label", [f("label"), t(" starts in")]),
      el("time", "chip-time", [], { datetime: [f("target_at")] }),
    ]),
  ],
};
