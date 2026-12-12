/**
 * The tournament's default templates (#948; contracts/screen.md, The tournament's hero): its phase
 * on the whole stage as the plan draws each frame (plan-screen-phases.svg, sheets 24 and 27), and
 * the `tournament_progress` and `finalist_cards` widgets. A phase draws only its own section
 * (`content[kind]`), so one template holds all ten; tourney.css and tourney-moments.css lay each
 * out at 1920 × 1080, tourney-motion.ts deals the finalists and counts the numbers up.
 */
import type { TreeNode } from "./tree.js";
import { el, f, img, not, sec, t } from "./tree-build.js";
import { WINDOW_PHASES } from "./templates-window.js";

/** A class with a value in it: a template cannot branch on a value, the look can (tourney.css). */
const cls = (base: string, field: string, extra = "") => ({
  class: [t(`${extra}canccu-widget__${base} canccu-widget__${base}--`), f(field)],
});
const title = (...children: TreeNode[]) => el("h1", "tourney-title", children);
/** A number the look counts up from 0 as the phase comes in (tourney-motion.ts). */
const count = (field: string) => el("strong", "tourney-count", [f(field)]);
const avatar = (field = "initial") =>
  el("span", "tourney-avatar", [f(field)], { "aria-hidden": [t("true")] });

/** The player card (the tournament's card, sheet 08): photo or initial, badges in one row. */
const CARD: TreeNode[] = [
  el("div", "tourney-face", [
    sec("photo_url", img("photo_url", "tourney-photo", [f("name")])),
    not("photo_url", el("span", "tourney-initial", [f("initial")])),
  ]),
  el("p", "tourney-name", [f("name")]),
  el("ul", "tourney-badges", [sec("badges", el("li", null, [f("text")]))]),
  el("p", "tourney-points", [count("points"), t(" season points")]),
  sec("best", el("p", "tourney-best", [t("Best: "), f("place"), t(" · "), f("session")])),
];

const AFTER: TreeNode[] = [
  sec(
    "reveal",
    sec("winner", el("h1", "tourney-winner", [f("name"), t(" wins")])),
    sec("line", el("p", "tourney-lead", [f("line")])),
    sec(
      "mvp",
      el("div", "tourney-mvp", [
        el("p", "tourney-mvp-label", [f("award")]),
        el("p", "tourney-mvp-name", [
          f("name"),
          el("span", "tourney-star", [t("★")], { "aria-hidden": [t("true")] }),
          t(" +"),
          f("points"),
        ]),
        sec("stat", el("p", "tourney-mvp-stat", [f("stat")])),
      ]),
    ),
    sec(
      "moved",
      el("div", "tourney-moves", [
        el("p", "tourney-panel-title", [t("Standings")]),
        el("ul", null, [
          sec(
            "moves",
            el(
              "li",
              null,
              [
                el("span", "tourney-row-name", [
                  f("name"),
                  sec("before_text", t(" "), f("before_text"), t(" →")),
                  t(" "),
                  f("after_text"),
                ]),
                sec("delta", el("strong", null, [f("delta")])),
              ],
              cls("tourney-move", "move"),
            ),
          ),
        ]),
      ]),
    ),
  ),
  sec(
    "race",
    title(f("kicker")),
    el("ol", "tourney-race", [
      sec(
        "rows",
        el(
          "li",
          null,
          [
            avatar(),
            el("span", "tourney-race-lane", [
              el("span", "tourney-race-name", [f("name")], cls("tourney-race-bar", "bar")),
            ]),
            el("strong", null, [f("points")]),
            el("span", "tourney-cut", [f("cut_label")]),
          ],
          cls("tourney-race-row", "zone"),
        ),
      ),
    ]),
    sec("callout", el("p", "tourney-callout", [f("callout")])),
  ),
  sec(
    "finalists",
    el("ul", "tourney-deck", [
      sec(
        "cards",
        el("li", "tourney-deal", [
          el("div", "tourney-deal-lines", [
            el("p", "tourney-deal-kicker", [t("Finalist")]),
            el("p", "tourney-deal-place", [f("index"), t(" of "), f("of")]),
            el("p", "tourney-deal-points", [t("Season points "), count("points")]),
            sec("best", el("p", "tourney-line", [t("Best: "), f("place"), t(" · "), f("session")])),
            sec("next", el("p", "tourney-deal-next", [t("Next: "), f("next")])),
          ]),
          el("div", "tourney-card", CARD),
        ]),
      ),
    ]),
  ),
  sec(
    "champion",
    // Two columns (PO, 2026-12-06): the 3:4 portrait, then the crowned title and the card; the
    // others smaller along the foot of the right column (sheet 24, 6).
    sec(
      "card",
      el("div", "tourney-portrait", [
        // The Winner photo the crew took, else the card's own, else the initial (compose).
        sec("photo_url", img("photo_url", "tourney-photo", [f("name")])),
        not("photo_url", el("span", "tourney-initial", [f("initial")])),
      ]),
      el("div", "tourney-champ", [
        el("span", "tourney-crown", [], { "aria-hidden": [t("true")] }),
        el("h1", "tourney-champ-title", [t("Champion")]),
        el("p", "tourney-champ-name", [f("name")]),
        // The card's badges, season points and best result.
        ...CARD.slice(2),
      ]),
    ),
    el("ul", "tourney-podium", [
      sec("podium", el("li", null, [avatar(), el("p", null, [f("place"), t(" · "), f("name")])])),
    ]),
  ),
];

export const TOURNEY_TEMPLATES: Readonly<Record<string, readonly TreeNode[]>> = {
  tournament: [
    el(
      "div",
      null,
      [
        // The reveal's and the champion's confetti, drawn by the look (tourney-moments.css).
        el("div", "tourney-confetti", [], { "aria-hidden": [t("true")] }),
        // The window's head (#1089): the phase as a chip, the cup line, the name biggest.
        sec(
          "over_text",
          el("div", "tw-head", [
            el("p", "tw-chip", [f("kicker")]),
            el("p", "tourney-over", [f("over_text")]),
            // "First match 23:20" (r2-04), "Starts 23:24 · in 03:00" (05): top right.
            sec("head_when", el("p", "tw-head-when", [f("label"), t(" "), el("strong", "tw-time", [f("text")]), sec("at", el("span", "tw-in", [t(" · in "), el("time", "tw-time", [], { datetime: [f("at")] })]))])), // prettier-ignore
          ]),
          el("h1", "tw-heading", [f("heading")]),
        ),
        not("over_text", el("p", "tourney-over", [f("session.tournament.name"), t(" · "), f("title")])), // prettier-ignore
        el("div", "tourney-body", [...WINDOW_PHASES, ...AFTER]),
      ],
      cls("tourney", "look"),
    ),
  ],
  // "Round 3 of 5, matches done" with the stepped bar: ten steps, `level` of them lit.
  tournament_progress: [
    el("p", "kicker", [t("Tournament")]),
    el("p", "title", [f("title")]),
    el("p", "big", [f("text")]),
    el("div", null, [], cls("tourney-bar", "level")),
  ],
  finalist_cards: [
    el("p", "title", [f("title")]),
    el("ul", "tourney-cards", [sec("cards", el("li", "tourney-card", CARD))]),
  ],
};
