/**
 * "Pizza is here" on the full screen (#1184, decision 1 and 8; frame r5-01): the box's words grown
 * into a poster. The title across the top with the bar of its hold under it, the food art, the
 * counts and who ordered, the "Collect at" panel, the order's names as chips and the "Your order"
 * QR, with the celebration effects behind it. Moments' Pizza is here carries the fields (its
 * `names` mark it); `posterView` adds the words a template cannot work out.
 */
import type { TreeNode } from "./tree.js";
import { el, f, img, sec, t } from "./tree-build.js";
import { DRAIN, FX } from "./templates-window.js";

type View = Record<string, unknown>;

const plural = (n: unknown, one: string, many: string): string =>
  `${String(n)} ${n === 1 ? one : many}`;

/** The poster's fields when the card is a food arrival with the order's names, else null. */
export function posterView(view: View): View | null {
  if (view.art_kind !== "food" || !Array.isArray(view.names)) return null;
  const holder = typeof view.holder_name === "string" ? view.holder_name : null;
  return {
    counts: `${plural(view.pizza_count, "pizza", "pizzas")} for ${plural(view.people_count, "person", "people")}`, // prettier-ignore
    by: holder === null ? null : ` · ordered by ${holder}`,
    pickup: typeof view.pickup === "string" ? view.pickup : "the pickup point",
    in_order: `In this order · ${String(view.people_count)}`,
  };
}

export const POSTER: TreeNode[] = [
  FX,
  el("div", "poster", [
    el("p", "poster-head", [el("span", "poster-chip", [t("Food")]), f("body")]),
    el("p", "poster-title", [f("title"), t("!")]),
    DRAIN,
    // The food picture comes from announce.css's `--lanstage-ann-picture` of the food art.
    el("div", null, [], { class: [t("lanstage-widget__poster-art lanstage-widget__ann-art--food")], "aria-hidden": [t("true")] }), // prettier-ignore
    el("div", "poster-main", [
      sec("food_poster", el("p", "poster-counts", [el("strong", null, [f("counts")]), f("by")])),
      sec("food_poster", el("div", "poster-pickup", [el("span", "poster-pickup-label", [t("Collect at")]), el("strong", "poster-pickup-place", [f("pickup")])])), // prettier-ignore
      sec("food_poster", el("p", "poster-in", [f("in_order")])),
      el("ul", "poster-names", [sec("names", el("li", null, [f("name")]))]),
      sec("names_more", el("p", "poster-more", [f("names_more")])),
    ]),
    sec("qr", el("figure", "poster-qr", [img("image_url", "code"), el("figcaption", "caption", [f("label")])])), // prettier-ignore
  ]),
];
