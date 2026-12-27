/**
 * The evening's stories (#950; sheet 24's Evening views and its spotlight frame): the player
 * spotlight on the tournament's player card, the night's stat highlights, a rivalry, the biggest
 * climber, the latest session's recap and the best moments. The decks deal one item at a time by
 * the server's clock (tourney-motion.ts), as the finalist intro does; show.css lays them out.
 */
import type { TreeNode } from "./tree.js";
import { el, f, img, not, sec, t, w } from "./tree-build.js";

const avatar = (field = "initial") =>
  el("span", "show-avatar", [f(field)], { "aria-hidden": [t("true")] });
/** A person's initial and name on one line. */
const who = (part = "show-who") => el("p", part, [avatar(), t(" "), el("span", null, [f("name")])]); // prettier-ignore
/** One item of a list on at a time: tourney-motion.ts deals the deck. */
const deck = (field: string, ...children: TreeNode[]) =>
  el("ul", "show-deck", [sec(field, el("li", "show-deal", children))]);

/** The player card (the tournament's, sheet 08): photo or initial, the name, badges, points. */
const SPOT: TreeNode[] = [
  el("p", "show-headline", [f("headline")]),
  el("div", "show-spot", [
    el("div", "tourney-face", [
      sec("photo_url", img("photo_url", "tourney-photo", [f("name")])),
      not("photo_url", el("span", "tourney-initial", [f("initial")])),
    ]),
    el("div", "show-spot-lines", [
      el("p", "tourney-name", [f("name")]),
      el("ul", "tourney-badges", [sec("badges", el("li", null, [f("text")]))]),
      el("p", "tourney-points", [el("strong", null, [f("points")]), t(" "), sec("points_word", f("points_word")), not("points_word", w("tourney.season_points"))]), // prettier-ignore
    ]),
  ]),
];

const RIVAL: TreeNode[] = [
  avatar(),
  t(" "),
  el("span", "show-rival-name", [f("name")]),
  t(" "),
  el("strong", "show-wins", [f("wins")]),
];

export const SHOW_TEMPLATES: Readonly<Record<string, readonly TreeNode[]>> = {
  player_spotlight: [el("p", "title", [f("title")]), deck("cards", ...SPOT)],
  stat_highlight: [
    el("p", "title", [f("title")]),
    deck(
      "cards",
      el("p", "show-kicker", [f("title")]),
      // The stat's words around its number, as the event's language puts them (#1648).
      el("p", "show-value", [sec("lead", f("lead"), t(" ")), el("strong", null, [f("value")]), sec("unit", t(" "), f("unit"))]), // prettier-ignore
      who(),
      el("p", "show-session", [f("session")]),
    ),
  ],
  rivalry: [
    el("p", "title", [f("title")]),
    el("div", "show-versus", [
      sec("a", el("p", "show-rival", RIVAL)),
      el("span", "show-vs", [w("tourney.versus")]),
      sec("b", el("p", "show-rival", RIVAL)),
    ]),
    el("p", "show-line", [f("text")]),
  ],
  climber: [
    el("p", "title", [f("title")]),
    el("p", "show-value", [
      el("span", null, [], { class: [t("lanstage-widget__trend lanstage-widget__trend--up")] }),
      el("strong", null, [f("delta")]),
    ]),
    who(),
    el("p", "show-line", [f("text")]),
  ],
  session_recap: [
    el("p", "title", [f("title")]),
    sec("session", el("p", "show-session", [f("name")])),
    el("ol", "show-podium", [
      sec(
        "podium",
        el("li", null, [
          el("span", "show-place", [f("place")]),
          t(" "),
          avatar(),
          t(" "),
          el("span", "show-rival-name", [f("name")]),
          t(" "),
          el("strong", "show-wins", [f("points")]),
        ]),
      ),
    ]),
    el("ul", "show-awards", [
      sec("awards", el("li", null, [f("text")])),
      sec("stat", el("li", null, [f("text")])),
    ]),
  ],
  best_moments: [
    el("p", "title", [f("title")]),
    el("div", "show-moments", [
      sec("photo_url", img("photo_url", "show-photo", [f("title")])),
      deck(
        "moments",
        el("p", "show-kicker", [f("kicker")]),
        // A winner's line names them ("Nova takes 1st"): the avatar beside it, no name again (#1666).
        sec("winner", el("p", "show-value", [avatar(), t(" "), el("span", null, [f("headline")])], { class: [t("lanstage-widget__show-value lanstage-widget__show-won")] })), // prettier-ignore
        not("winner", el("p", "show-value", [f("headline")]), who()),
      ),
    ]),
  ],
};
