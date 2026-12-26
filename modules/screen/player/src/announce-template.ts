/**
 * The announcement card (contracts/screen.md, Announcements by level, #780): one block on one left
 * edge in every role, its level's label and icon, the source's art, and the living details a full
 * screen keeps ticking. A template can test a field but not a value, so `announceView` turns the
 * level into the fields the template tests (`level_label`, `urgent`, `instruction`).
 */
import type { TreeNode } from "./tree.js";
import { THEME_BAND, el, f, img, not, sec, t, title, w } from "./tree-build.js";
import { POSTER, posterView } from "./announce-poster.js";
import { say } from "./words.js";
import type { ScreenKey } from "./words.js";

type View = Record<string, unknown>;

/** An image on the event's hostname, or a picture handed in as data (the demo shots). */
export const CARD_URL = /^(\/(?!\/)[\x21-\x7e]*|data:image\/[a-z+]+;base64,[A-Za-z0-9+/=]+)$/;

/** The words a person reads for each level: never the level's code (the plan's constraints). */
const LABELS: Readonly<Record<string, ScreenKey>> = {
  info: "label.info",
  important: "label.important",
  urgent: "label.urgent",
  emergency: "label.emergency",
};
const ICONS = new Set(["info", "wifi", "food", "trophy", "clock", "door", "search", "megaphone"]);
const ART_KINDS = new Set(["food", "game"]);

const text = (v: unknown): string | null =>
  typeof v === "string" && v.trim() !== "" ? v.trim() : null;

/**
 * The view the template draws. Urgent and the emergency wear the warning sign whatever icon was
 * picked and carry no decoration (no art, no second beat): the PO's "no decoration" row. Their
 * instruction is the ticker line, else the body, as the ticker would have carried it.
 */
export function announceView(view: View): View {
  const level = typeof view.level === "string" && view.level in LABELS ? view.level : "info";
  const alarm = level === "urgent" || level === "emergency";
  const art = view.art as { kind?: unknown; url?: unknown } | null | undefined;
  const kind = !alarm && typeof art?.kind === "string" && ART_KINDS.has(art.kind) ? art.kind : null;
  const url =
    kind !== null && typeof art?.url === "string" && CARD_URL.test(art.url) ? art.url : null;
  const icon = typeof view.icon === "string" && ICONS.has(view.icon) ? view.icon : "info";
  return {
    ...view,
    level,
    level_label: say(LABELS[level] ?? "label.info"),
    icon: alarm ? "alert" : icon,
    ...(level === "urgent" ? { urgent: true } : {}),
    instruction: alarm ? (text(view.ticker_line) ?? text(view.body)) : null,
    // Which text the band carries: one taken from the body is not said twice (announce.css).
    band_from: !alarm ? null : text(view.ticker_line) !== null ? "line" : "body",
    second_line: alarm ? null : text(view.second_line),
    art_kind: kind,
    art_url: url,
    food_poster: posterView({ ...view, art_kind: kind }),
  };
}

const ICON: TreeNode = el("span", null, [], {
  class: [t("lanstage-widget__icon lanstage-widget__icon--"), f("icon")],
  "aria-hidden": [t("true")],
});

/** The label: from the crew says so and never who (L15); `urgent` keeps its own span (R6). */
const LABEL: TreeNode = el(
  "p",
  null,
  [
    ICON,
    sec("from_crew", el("span", "label-text", [w("label.from_crew")])),
    not(
      "from_crew",
      sec("urgent", el("span", "urgent", [w("label.urgent")])),
      not("urgent", el("span", "label-text", [f("level_label")])),
    ),
  ],
  { class: [t("lanstage-widget__kicker lanstage-widget__kicker--"), f("level")] },
);

/**
 * The living details (D7): "Posted …" starts as words the device then keeps current
 * (announce-motion.ts), so `fillCountdowns` leaves them alone; the countdown's empty `<time>` is
 * the one it counts. No time left: the card's own time on screen read as the news's (#1183, the
 * product owner on "3 min left" under "Pizza is here").
 */
const DETAILS: TreeNode = el("p", "details", [
  el("time", "posted", [w("label.posted_now")], { datetime: [f("starts_at")] }),
  sec(
    "countdown_at",
    el("span", "countdown", [
      w("countdown.starts_in"),
      t(" "),
      el("time", "countdown-time", [], { datetime: [f("countdown_at")] }),
    ]),
  ),
]);

/** The source's art (D8): its own picture when it has one, else the look's for its kind. */
const ART: TreeNode = sec(
  "art_kind",
  el("div", null, [sec("art_url", img("art_url", "art-img"))], {
    class: [t("lanstage-widget__ann-art lanstage-widget__ann-art--"), f("art_kind")],
    "aria-hidden": [t("true")],
  }),
);

/**
 * Beside the tournament's story (r2-01a, #1098): the frame's small card, its label, title, body
 * and who sent it when; compose sets `beside_story` and `posted_text` (compose/tourney.ts).
 */
const BESIDE_STORY: TreeNode = el("div", "ann-card", [
  el("p", "ann-card-label", [w("label.announcement")]),
  el("p", "ann-card-title", [f("title")]),
  el("p", "ann-card-body", [f("body")]),
  el("p", "ann-card-from", [f("posted_text")]),
]);

/** The announcement's own block (D12): the label, title, body and details on one left edge. */
const BLOCK: TreeNode[] = [
  THEME_BAND,
  ART,
  el(
    "div",
    null,
    [
      LABEL,
      // An edit's chip (L13); the ticker line shows only in the ticker role (L4, claims.css).
      sec("updated", el("p", "updated", [w("label.updated")])),
      title("title"),
      el("p", "body", [f("body")]),
      sec("second_line", el("p", "second", [f("second_line")])),
      DETAILS,
      sec("ticker_line", el("p", "ticker-line", [f("ticker_line")])),
    ],
    {
      class: [
        t("lanstage-widget__level lanstage-widget__level--"),
        f("level"),
        sec("band_from", t(" lanstage-widget__band-from--"), f("band_from")),
      ],
    },
  ),
  // In the ticker's place at urgent and the emergency (D6), outside the block so it spans the box.
  sec("instruction", el("p", "instruction", [f("instruction")])),
];

export const ANNOUNCEMENT: TreeNode[] = [
  sec("beside_story", BESIDE_STORY),
  // Pizza is here's full-screen poster (#1184, r5-01; announce-poster.ts).
  not("beside_story", sec("food_poster", ...POSTER), not("food_poster", ...BLOCK)),
];

/** The claim's QR to the details, drawn in the nearby content's column (widget.ts, `drawAside`). */
export const ASIDE_QR: TreeNode[] = [
  sec(
    "qr",
    el("figure", "qr", [img("image_url", "code"), el("figcaption", "caption", [f("label")])]),
  ),
];
