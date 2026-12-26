/**
 * The reveal as the redesigned full frames draw it (#1090; s1-redesign 08s1, 08s2, r2-08a/b,
 * r3-08s4, 08t1, 09a, r3-09b, 09c): the `reveal` section of the `tournament` template. While its run
 * plays, each frame is a `tr-frame` with its own times, and tourney-motion.ts shows the one the
 * clock is in; after it the recap and the standings are pages of a `tw-cycle`. The words come ready
 * from compose (src/compose/tourney-reveal.ts); tourney-reveal.css and tourney-reveal-board.css lay
 * them out.
 */
import type { TreeNode } from "./tree.js";
import { el, f, not, sec, t, w } from "./tree-build.js";

const hidden = { "aria-hidden": [t("true")] };
/** A class with one value, or two (a template cannot branch on a value, the look can). */
const cls = (base: string, ...fields: string[]) => ({
  class: fields.flatMap((field, i) => [t(`${i === 0 ? "" : " "}lanstage-widget__${base} lanstage-widget__${base}--`), f(field)]), // prettier-ignore
});
const face = (field = "initial") => el("span", "tr-face", [f(field)], hidden);
/** An award's icon, drawn by the look from its name (star, crosshair, bolt, medal). */
const icon = (base: string) => el("span", null, [], { ...cls(base, "icon"), ...hidden });

/** A two-sided match's score, the winner's count first: a team's (08t1) or a solo winner's. */
const SCORE = el("p", "tr-score", [el("strong", "tourney-count", [f("winner")]), el("span", "tr-dash", [t(" – ")]), f("other")]); // prettier-ignore

/** 08s1 and 08t1: the winner slams in. */
const WINNER: TreeNode = el("div", "tr-winner", [
  el("p", "tr-kicker", [f("kicker")]),
  sec(
    "solo",
    el("div", "tr-slam", [
      face(),
      el("div", "tr-slam-words", [
        el("p", "tr-place", [f("place_text")]),
        el("h1", "tr-name", [f("name")]),
        sec("points_text", el("p", "tr-points", [f("points_text")])),
        sec("score", SCORE),
      ]),
    ]),
  ),
  sec(
    "team",
    el("h1", "tr-name", [f("name")]),
    el("p", "tr-wins", [w("reveal.wins")]),
    el("div", "tr-versus", [
      el("p", "tr-faces", [sec("members", face())]),
      sec("score", SCORE),
      el("p", "tr-losers", [sec("others", face())]),
    ]),
  ),
  // "then" "2nd Pike · 3rd Kestrel" "· and 5 who took part", or the team's "→ where" and the drop.
  sec(
    "line",
    el("p", "tr-line", [
      sec("lead", el("span", "tr-line-lead", [f("lead"), t(" ")])),
      el("strong", "tr-line-strong", [f("strong")]),
      sec("to", el("span", "tr-line-to", [t(" "), f("to")])),
      sec("tail", el("span", "tr-line-tail", [t(" "), f("tail")])),
    ]),
  ),
]);

/** The podium 2-1-3 with the points (08s2, and the recap's 09a). */
const PODIUM: TreeNode = el("ol", "tr-podium", [
  sec(
    "steps",
    el(
      "li",
      null,
      [
        face(),
        el("p", "tr-step-name", [f("name")]),
        el("p", "tr-step-points", [f("points_text")]),
        el("p", "tr-block", [f("place_text")]),
      ],
      cls("tr-step", "step"),
    ),
  ),
]);
const TOOK_PART: TreeNode = sec(
  "took_part",
  el("p", "tr-took", [
    el("span", "tr-took-label", [f("label"), t(": ")]),
    f("names"),
    sec("more", el("span", "tr-took-more", [t(" "), f("more")])),
  ]),
);

const PLACES: TreeNode = el("div", "tr-places", [
  el("p", "tr-kicker", [f("title"), t(" · "), w("reveal.places")]),
  PODIUM,
  TOOK_PART,
]);

/** One award: its name in its colour, who, the points, the reason's one line. */
const AWARD_WORDS: TreeNode[] = [
  el("p", null, [f("award")], cls("tr-award-name", "size")),
  el("p", "tr-award-who", [face(), el("span", "tr-award-player", [f("name")])]),
  el("p", "tr-award-points", [f("points_text")]),
  sec("reason", el("p", "tr-award-reason", [f("reason")])),
];
const AWARDS: TreeNode = el("div", "tr-awards", [
  el("p", "tr-kicker", [f("kicker")]),
  // r2-08a: the icon's medallion on the player's big avatar beside the words.
  sec("one", el("div", null, [el("div", "tr-medal", [el("span", "tr-big-face", [f("initial")], hidden), icon("tr-medallion")]), el("div", "tr-award-text", AWARD_WORDS)], cls("tr-award-one", "icon"))), // prettier-ignore
  // r2-08b: up to three cards side by side, dealt 1.5 s apart by the look.
  not("one", el("ul", "tr-cards", [sec("cards", el("li", null, [icon("tr-medallion"), ...AWARD_WORDS], cls("tr-card", "icon")))])), // prettier-ignore
]);

/** A standings row (r3-08s4, r3-09b, 09c): place, move, face, name and marks, gain, points. */
const ROW: TreeNode = el(
  "li",
  null,
  [
    sec("cut", el("span", "tr-cut", [w("reveal.cut"), t(" "), f("size")])),
    el("span", "tr-rank", [f("rank")]),
    el("span", "tr-move-col", [sec("move", el("span", null, [f("by")], cls("move", "dir")))]),
    face(),
    el("span", "tr-row-name", [f("name")]),
    el("span", "tr-marks", [sec("marks", el("span", null, [], { ...cls("tr-mark", "icon", "fresh"), ...hidden }))]), // prettier-ignore
    el("span", "tr-was", [f("was_text")]),
    el("span", "tr-gain", [f("gained_text")]),
    el("strong", "tr-row-points", [f("points")]),
  ],
  // Its row in the old order (`from-3`): a template holds no data- attribute (tourney-motion.ts).
  cls("tr-row", "lit", "zone", "from"),
);
const COLUMNS: TreeNode = el("div", null, [sec("columns", el("ol", "tr-col", [sec("rows", ROW)]))], cls("tr-cols", "density")); // prettier-ignore
const MORE: TreeNode = sec("more_text", el("p", "tr-more", [f("more_text")]));

const BOARD: TreeNode = el("div", "tr-board", [
  el("div", "tr-board-head", [el("h1", "tr-board-title", [f("title")]), el("p", "tr-board-sub", [f("sub")])]), // prettier-ignore
  COLUMNS,
  MORE,
  sec(
    "callout",
    el("p", "tr-callout", [
      sec("lead", el("span", "tr-callout-lead", [f("lead"), t(" · ")])),
      sec("text", f("text")),
      not("text", w("reveal.new_awards"), t(" ")),
      sec("awards", el("span", "tr-callout-award", [icon("tr-icon"), f("text")])),
    ]),
  ),
]);

/** 09a: the session's recap in the zone, the clip's card drawn into by the player. */
const RECAP: TreeNode = el("div", "tr-recap", [
  el("div", "tr-recap-main", [
    el("div", "tr-recap-head", [el("p", "tw-chip", [w("reveal.recap")]), el("p", "tr-recap-over", [f("over_text")])]), // prettier-ignore
    el("h1", "tr-recap-heading", [f("heading")]),
    PODIUM,
    TOOK_PART,
  ]),
  el("div", "tr-recap-side", [
    sec("awards", el("div", null, [icon("tr-icon"), el("div", "tr-recap-award-text", [el("p", "tr-recap-award-label", [f("award"), t(" · "), f("points_text")]), el("p", "tr-recap-award-who", [f("name")]), sec("reason", el("p", "tr-recap-award-reason", [f("reason")]))])], cls("tr-recap-award", "icon"))), // prettier-ignore
    sec("stat", el("div", "tr-recap-stat", [el("strong", "tr-stat-value", [f("value")]), el("div", null, [el("p", "tr-stat-label", [f("label")]), el("p", "tr-stat-name", [f("name")])])])), // prettier-ignore
    sec("clip", el("div", "tr-clip", [el("p", "tourney-footage-by", [f("by")])])),
  ]),
]);

/** r3-09b and 09c: the cup's standings in the zone, with the legend of the marks. */
const STANDINGS: TreeNode = el("div", "tr-standings", [
  el("div", "tr-standings-head", [
    el("p", "tw-chip", [w("reveal.standings")]),
    el("h1", "tr-standings-cup", [f("cup")]),
    sec("final_text", el("p", "tr-standings-final", [f("final_text")])),
  ]),
  COLUMNS,
  MORE,
  el("p", "tr-legend", [sec("legend", el("span", "tr-legend-item", [icon("tr-icon"), f("name")]))]),
]);

export const REVEAL: TreeNode = sec(
  "reveal",
  sec(
    "bleed",
    el("div", "tr-seq", [
      sec(
        "frames",
        el(
          "div",
          null,
          [
            el("time", "tr-from", [], { datetime: [f("from")] }),
            el("time", "tr-until", [], { datetime: [f("until")] }),
            sec("winner", WINNER),
            sec("places", PLACES),
            sec("awards", AWARDS),
            sec("standings", BOARD),
          ],
          cls("tr-frame", "kind"),
        ),
      ),
    ]),
  ),
  not(
    "bleed",
    // When the pages' turns start (tourney-motion.ts): the run's end.
    el("time", "tw-cycle-from", [], { datetime: [f("cycle_from")] }),
    el("div", "tw-cycle", [
      sec("pages", el("div", null, [sec("recap", RECAP), sec("board", STANDINGS)], cls("tw-page", "kind"))), // prettier-ignore
    ]),
  ),
);
