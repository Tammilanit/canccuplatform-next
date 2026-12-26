/**
 * The idle rotation's hero items (#787 D1, sheet 01) in the player's default templates
 * (templates.ts): the coming hours and the food box, which in the hero adds its order's QR and a
 * live countdown (the look shows those two only there, food.css).
 */
import type { TreeNode } from "./tree.js";
import { el, f, img, not, sec, t, w } from "./tree-build.js";

/** The QR handoff any widget may carry (contracts/screen.md, QR handoff). */
const QR: TreeNode = sec(
  "qr",
  el("figure", "qr", [img("image_url", "code"), el("figcaption", "caption", [f("label")])]),
);

// A template cannot compute, so a place on the line travels as classes, ten minutes a column
// (src/compose/timeline.ts); the look sets the grid (timeline.css, timeline-cols.css).
const at = (col: string, cols: string): TreeNode[] => [
  t(" lanstage-widget__col-"),
  f(col),
  t(" lanstage-widget__cols-"),
  f(cols),
  t(" lanstage-widget__lane-"),
  f("row"),
  t(" lanstage-widget__span--"),
  f("kind"),
];

// An item is two parts in its lane: its box, as long as it runs, and its label from its start,
// which runs on past a short box into the room the server gave it.
const BOX = el("i", null, [], { class: [t("lanstage-widget__block"), ...at("col", "cols")] });
const SPAN = el(
  "div",
  null,
  [
    el("strong", "name", [f("name")]),
    el("span", "range", [f("range_text")]),
    sec("place", el("span", "where", [f("place")])),
  ],
  {
    class: [
      t("lanstage-widget__span lanstage-widget__span--"),
      f("align"),
      ...at("label_col", "label_cols"),
    ],
  },
);

// The same items as a day schedule (amendment 4), time · name · place, for a box whose line would
// cut a name or leave an item out: the player picks the form once it is laid out (timeline-fit.ts).
const SLOT = el("li", "slot", [
  el("span", "starts", [f("starts_text")]),
  el("span", "what", [
    el("strong", "name", [f("name")]),
    sec("place", el("span", "where", [f("place")])),
  ]),
]);

// The stair form (frame 10b; a narrow box, src/compose/timeline.ts): a row an item, its bar by
// the same columns and its name in the room the server found beside it.
const STAIR_ROW = el("li", null, [
  el("i", null, [], {
    class: [
      t("lanstage-widget__block lanstage-widget__span--"),
      f("kind"),
      t(" lanstage-widget__col-"),
      f("col"),
      t(" lanstage-widget__cols-"),
      f("cols"),
    ],
  }),
  el("strong", null, [f("name")], {
    class: [
      t("lanstage-widget__stair-label lanstage-widget__stair-label--"),
      f("stair_align"),
      t(" lanstage-widget__col-"),
      f("stair_col"),
      t(" lanstage-widget__cols-"),
      f("stair_cols"),
    ],
  }),
]);

const MARK = el(
  "p",
  null,
  [el("span", "mark-label", [f("label")]), el("span", "mark-time", [f("at_text")])],
  {
    class: [
      t("lanstage-widget__mark lanstage-widget__mark--"),
      f("align"),
      t(" lanstage-widget__col-"),
      f("col"),
    ],
  },
);

/** The run of show's footer (#1088, frames 10a and 10b): the page it shows, and a dot a page. */
export const PAGES = sec(
  "page",
  el("p", "pages", [
    el("span", "page-label", [f("page")]),
    el("span", "dots", [
      sec(
        "pages",
        el("span", null, [], {
          class: [t("lanstage-widget__dot lanstage-widget__dot--"), f("state")],
        }),
      ),
    ]),
  ]),
);

export const LIVING_TEMPLATES: Readonly<Record<string, readonly TreeNode[]>> = {
  agenda_timeline: [
    el("p", "title", [f("title")]),
    sec("subtitle", el("p", "subtitle", [f("subtitle")])),
    // The stair form's short span, beside the heading ("next 4 h"); the look draws it there only.
    sec("form", el("p", "span-text", [w("timeline.next"), t(" "), f("hours"), t(" h")])),
    el(
      "div",
      null,
      [
        el("div", "lanes", [sec("items", BOX, SPAN)]),
        el("ol", "stair", [sec("stair", STAIR_ROW)]),
        el("div", "marks", [sec("marks", MARK)]),
        el("div", "axis", [sec("ticks", el("span", "tick", [f("text")]))]),
        // The now line is a bar over the whole line (widget.ts, fillCountdowns): its progress is
        // how far the clock is along it, also offline.
        el("time", null, [el("span", "now-pill", [w("timeline.now")])], {
          datetime: [f("to")],
          class: [
            t("lanstage-widget__now lanstage-widget__bar lanstage-widget__bar--"),
            f("span_seconds"),
            t("s"),
          ],
        }),
      ],
      { class: [t("lanstage-widget__track lanstage-widget__track--h"), f("hours")] },
    ),
    el("ol", "schedule", [sec("items", SLOT)]),
    PAGES,
  ],
  // The lead, then a row per order (D2), in the server's words; never the API's state (#771).
  // Each time with what it is (#982). A row draws both its status, for the ticker's one line, and
  // what it adds to the lead, for the box (food.css shows one).
  food_status: [
    sec("title", el("p", "title", [f("title")])),
    // After "Pizza is here" played full screen, the quiet card (#1184, r5-02); food.css hides the
    // order's other lines while it shows.
    sec(
      "arrived",
      el("div", "arrived", [
        el("p", "arrived-order", [f("order_text")]),
        el("p", "arrived-title", [w("food.here")]),
        el("p", "arrived-collect", [sec("place", w("food.collect_at"), t(" "), el("strong", null, [f("place")])), not("place", sec("holder", w("food.collect_from"), t(" "), el("strong", null, [f("holder")])))]), // prettier-ignore
        el("p", "arrived-counts", [f("counts_text")]),
        sec("arrived_text", el("p", "arrived-when", [f("arrived_text"), sec("ago_text", t(" · "), f("ago_text"))])), // prettier-ignore
        sec("qr", el("span", "arrived-qr", [img("image_url", "code")])),
      ]),
    ),
    sec(
      "big_text",
      el("p", "lead", [
        sec("big_label", el("span", "label", [f("big_label")])),
        el("strong", "big", [f("big_text")]),
      ]),
    ),
    sec(
      "countdown_at",
      el("p", "clock", [
        sec("countdown_label", el("span", "clock-label", [f("countdown_label")])),
        el("time", "countdown", [], { datetime: [f("countdown_at")] }),
      ]),
    ),
    sec(
      "orders",
      el("p", "row", [
        el("strong", "name", [f("pizzeria_name")]),
        el("span", "meta", [f("status_text")]),
        sec("detail_text", el("span", "detail", [f("detail_text")])),
      ]),
    ),
    // A claim's pizzeria is its headline, under the box's heading (#1006: one heading class).
    not("orders", el("p", "headline", [f("pizzeria_name")])),
    sec(
      "join",
      el("figure", "join", [img("image_url", "code"), el("figcaption", "caption", [f("label")])]),
    ),
    QR,
  ],
};
