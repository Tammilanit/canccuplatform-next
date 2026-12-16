/**
 * The default templates of #919's widgets (docs/design/widgets.md): a milestone's card, a new
 * photo popping over its box, and the "starts in" chip drawn inside another box (box-chip.ts).
 * They read only the fields contracts/screen.md documents for each type.
 */
import type { TreeNode } from "./tree.js";
import { el, f, img, not, sec, t } from "./tree-build.js";
import { DRAIN, FX } from "./templates-window.js";

export const POP_TEMPLATES: Readonly<Record<string, readonly TreeNode[]>> = {
  // The number big, what it counts under it; the look rolls it in and celebrates by level. Its
  // full screen (#1184, r5-03) adds the chip, the reached line, its bar, three facts and effects.
  milestone: [
    FX,
    sec("full", el("p", "chip", [f("kicker")])),
    el("p", "kicker", [t("Milestone")]),
    el("p", "big", [f("value_text")]),
    not("full", el("p", "label", [f("label")]), sec("reached_text", el("p", "reached", [f("reached_text")]))), // prettier-ignore
    sec("full", el("p", "label", [f("label")]), el("p", "reached", [f("reached_text")])),
    DRAIN,
    el("ul", "tiles", [sec("full", sec("tiles", el("li", null, [el("strong", null, [f("value")]), el("span", null, [f("label")])])))]), // prettier-ignore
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
