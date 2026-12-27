/**
 * The tournament's default templates (#948; contracts/screen.md, The tournament's hero): its phase
 * on the whole stage as the plan draws each frame (plan-screen-phases.svg, sheets 24 and 27), and
 * the `tournament_progress` and `finalist_cards` widgets. A phase draws only its own section
 * (`content[kind]`), so one template holds all ten; tourney.css and tourney-moments.css lay each
 * out at 1920 × 1080, tourney-motion.ts deals the finalists and counts the numbers up.
 */
import type { TreeNode } from "./tree.js";
import { el, f, img, not, sec, t, w } from "./tree-build.js";
import { DRAIN, FX, WINDOW_PHASES } from "./templates-window.js";
import { REVEAL } from "./templates-reveal.js";

/** A class with a value in it: a template cannot branch on a value, the look can (tourney.css). */
const cls = (base: string, field: string, extra = "") => ({
  class: [t(`${extra}lanstage-widget__${base} lanstage-widget__${base}--`), f(field)],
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
  // The word one or many from compose (#1648); a card without it, the catalog's.
  el("p", "tourney-points", [count("points"), t(" "), sec("points_word", f("points_word")), not("points_word", w("tourney.season_points"))]), // prettier-ignore
  sec(
    "best",
    el("p", "tourney-best", [w("tourney.best"), t(" "), f("place"), t(" · "), f("session")]),
  ),
];

const AFTER: TreeNode[] = [
  REVEAL,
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
    // The deck's class carries each card's dwell, the tournament's (#1184, tourney-motion.ts).
    el(
      "ul",
      null,
      [
        sec(
          "cards",
          el("li", "tourney-deal", [
            el("div", "tourney-deal-lines", [
              el("p", "tourney-deal-kicker", [w("tourney.finalist")]),
              el("p", "tourney-deal-place", [f("index"), t(" "), w("tourney.of"), t(" "), f("of")]),
              el("p", "tourney-deal-points", [
                w("tourney.season_points_label"),
                t(" "),
                count("points"),
              ]),
              sec(
                "best",
                el("p", "tourney-line", [
                  w("tourney.best"),
                  t(" "),
                  f("place"),
                  t(" · "),
                  f("session"),
                ]),
              ),
              sec(
                "next",
                el("p", "tourney-deal-next", [w("tourney.next_line"), t(" "), f("next")]),
              ),
            ]),
            el("div", "tourney-card", CARD),
          ]),
        ),
      ],
      cls("tourney-deck", "card_seconds"),
    ),
    DRAIN,
  ),
  sec(
    "champion",
    // As the frame (r5-06): the Winner photo big in its gold frame with the trophy's medal, then
    // the chip and the cup, "Champion", the name in the hero type, the result, the others, how
    // many played and the bar of the whole hold (the root's `drain`, found up the scopes).
    el("div", "tourney-portrait", [
      // The Winner photo the crew took, else the card's own, else the initial (compose).
      sec("card", sec("photo_url", img("photo_url", "tourney-photo", [f("name")])), not("photo_url", el("span", "tourney-initial", [f("initial")]))), // prettier-ignore
      el("span", "tourney-medal", [], { "aria-hidden": [t("true")] }),
    ]),
    el("div", "tourney-champ", [
      el("p", "tourney-champ-head", [el("span", "tourney-champ-chip", [w("tourney.champion_title")]), el("span", "tourney-champ-cup", [f("cup_text")])]), // prettier-ignore
      el("h1", "tourney-champ-title", [w("tourney.champion_title")]),
      // The hero type, a step down for a long nick (`name_size`, compose) so it keeps its line.
      sec("card", el("p", null, [f("name")], cls("tourney-champ-name", "name_size"))),
      el("p", "tourney-champ-won", [f("won_text")]),
      sec("podium_text", el("p", "tourney-champ-podium", [f("podium_text")])),
      sec("played_text", el("p", "tourney-champ-played", [f("played_text")])),
      DRAIN,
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
        // The effects library's layer (#1184): the champion's four, the reveal's winner's.
        FX,
        // A full-screen stage's own clock top right, as it covers the header (r5-09a): the player
        // fills it from the device's clock (widget.ts, liveView). A span, so no countdown reads it.
        sec("head_clock", el("p", "tw-clock", [el("span", "tw-clock-date", [f("date")]), el("span", "tw-clock-time", [f("time")])])), // prettier-ignore
        // The window's head (#1089): the phase as a chip, the cup line, the name biggest.
        sec(
          "over_text",
          el("div", "tw-head", [
            el("p", "tw-chip", [f("kicker")]),
            el("p", "tourney-over", [f("over_text")]),
            // "First match 23:20" (r2-04), "Starts 23:24 · in 03:00" (05): top right.
            sec("head_when", el("p", "tw-head-when", [f("label"), t(" "), el("strong", "tw-time", [f("text")]), sec("at", el("span", "tw-in", [t(" · "), w("window.in"), t(" "), el("time", "tw-time", [], { datetime: [f("at")] })]))])), // prettier-ignore
          ]),
          el("h1", "tw-heading", [f("heading")]),
        ),
        // The reveal's frames carry their own kickers and heads (#1090).
        not("over_text", not("reveal", el("p", "tourney-over", [f("session.tournament.name"), t(" · "), f("title")]))), // prettier-ignore
        // The takeover arc's stage (#1184): `opening`, `box` or `final`, for the look.
        el("div", null, [...WINDOW_PHASES, ...AFTER], cls("tourney-stage", "stage", "lanstage-widget__tourney-body ")), // prettier-ignore
      ],
      cls("tourney", "look"),
    ),
  ],
  // "Round 3 of 5, matches done" with the stepped bar: ten steps, `level` of them lit. Heats
  // (#1495, D10, drawing 06): a step per heat (done, live, to come), "Heat 1 done · heat 2 live"
  // and "Final at 22:30" under it; a small box drops the kicker and those lines before the bar
  // (progress-fit.ts).
  tournament_progress: [
    el("p", "kicker", [w("tourney.title")]),
    el("p", "title", [f("title")]),
    el("p", "big", [f("text")]),
    sec("stepped", el("div", "heat-steps", [sec("steps", el("span", null, [], cls("heat-step", "state")))])), // prettier-ignore
    not("stepped", el("div", null, [], cls("tourney-bar", "level"))),
    sec("line", el("p", "progress-line", [f("line")])),
    sec("final_text", el("p", "progress-final", [f("final_text")])),
  ],
  finalist_cards: [
    el("p", "title", [f("title")]),
    el("ul", "tourney-cards", [sec("cards", el("li", "tourney-card", CARD))]),
  ],
};
