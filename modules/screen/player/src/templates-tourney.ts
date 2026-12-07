/**
 * The tournament's default templates (#948; contracts/screen.md, The tournament's hero): its phase
 * on the hero (plan-screen-phases.svg, sheets 24 and 27), and the `tournament_progress` and
 * `finalist_cards` widgets. A phase draws only its own section (`content[kind]`), so one template
 * holds all ten; tourney.css lays each out at 1920 × 1080.
 */
import type { TreeNode } from "./tree.js";
import { el, f, img, not, sec, t } from "./tree-build.js";

/** A class with a value in it: a template cannot branch on a value, the look can (tourney.css). */
const cls = (base: string, field: string) => ({
  class: [t(`canccu-widget__${base} canccu-widget__${base}--`), f(field)],
});
const names = (field: string, part = "tourney-names"): TreeNode =>
  el("ul", part, [sec(field, el("li", null, [f("name")]))]);

/** The player card (the tournament's card, sheet 08): photo or initial, badges in one row. */
const CARD: TreeNode[] = [
  el("div", "tourney-face", [
    sec("photo_url", img("photo_url", "tourney-photo", [f("name")])),
    not("photo_url", el("span", "tourney-initial", [f("initial")])),
  ]),
  el("p", "tourney-name", [f("name")]),
  el("ul", "tourney-badges", [sec("badges", el("li", null, [f("text")]))]),
  el("p", "tourney-points", [el("strong", null, [f("points")]), t(" season points")]),
  sec("best", el("p", "tourney-best", [t("Best: "), f("place"), t(" · "), f("session")])),
];

/** A team or a side: its name and its people. */
const TEAM: TreeNode = el("li", "tourney-team", [
  el("p", "tourney-team-name", [f("name")]),
  sec("room", el("p", "tourney-room", [t("Voice: "), f("room")])),
  names("members"),
]);

/** After Announce, who is not in voice yet and the room each joins (U22). */
const VOICE: TreeNode = sec(
  "voice",
  el("div", "tourney-voice", [
    el("p", "tourney-side-title", [t("Not in voice yet?")]),
    el("ul", null, [sec("people", el("li", null, [f("name"), sec("room", t(": "), f("room"))]))]),
  ]),
);

const PHASES: TreeNode[] = [
  sec(
    "last_call",
    el("p", "tourney-big", [
      t("Sign-up closes in "),
      el("time", "tourney-countdown", [], { datetime: [f("closes_at")] }),
    ]),
    el("p", "tourney-line", [
      f("registered_count"),
      t(" signed up"),
      sec("places", t(" · "), f("places"), t(" places")),
    ]),
  ),
  sec(
    "lobby",
    el("div", "tourney-main", [
      sec(
        "here",
        el("p", "tourney-big", [f("count"), el("small", null, [t(" of "), f("of"), t(" here")])]),
      ),
      sec("signed_up", el("p", "tourney-big", [f("count"), el("small", null, [t(" signed up")])])),
      sec("room", el("p", "tourney-line", [t("Join "), f("name"), t(" in Discord")])),
    ]),
    sec(
      "waiting",
      el("div", "tourney-side", [
        el("p", "tourney-side-title", [t("Still missing")]),
        names("missing"),
      ]),
    ),
  ),
  sec("teams", el("ul", "tourney-teams", [sec("teams", TEAM)]), VOICE),
  sec(
    "called",
    sec(
      "matches",
      el("p", "tourney-line", [f("label")]),
      el("ul", "tourney-teams", [sec("teams", TEAM)]),
    ),
    VOICE,
  ),
  sec(
    "live",
    sec(
      "bracket",
      el("p", "tourney-line", [
        t("Round "),
        f("round"),
        t(" of "),
        f("rounds"),
        t(" · "),
        f("done_text"),
      ]),
      el("div", "tourney-rounds", [
        sec(
          "columns",
          el("div", "tourney-round", [
            el("p", "tourney-round-label", [f("label")]),
            sec(
              "matches",
              el(
                "div",
                null,
                [
                  sec("teams", el("p", null, [f("name")], cls("tourney-side-row", "won"))),
                  not("teams", el("p", "tourney-tbd", [f("label")])),
                ],
                cls("tourney-match", "state"),
              ),
            ),
          ]),
        ),
      ]),
    ),
    VOICE,
    sec(
      "match_mode",
      sec(
        "match",
        el("p", "tourney-line", [f("label")]),
        el("ul", "tourney-teams", [sec("sides", TEAM)]),
      ),
      sec("lobby_room", el("p", "tourney-line", [t("Lobby: "), f("lobby_room")])),
    ),
  ),
  sec(
    "scoring",
    el("div", "tourney-main", [
      el("p", "tourney-sub", [t("Scores are being settled")]),
      sec("match", el("p", "tourney-line", [f("label")])),
    ]),
    sec(
      "board",
      el("div", "tourney-side", [
        el("p", "tourney-side-title", [t("Standings so far")]),
        el("ol", "tourney-standings", [
          sec(
            "rows",
            el("li", null, [f("rank"), t(" "), f("name"), el("strong", null, [f("points")])]),
          ),
        ]),
      ]),
    ),
  ),
  sec(
    "reveal",
    sec("winner", el("p", "tourney-winner", [f("name"), t(" wins")])),
    el("ol", "tourney-results", [
      sec(
        "results",
        el("li", null, [f("rank"), t(". "), f("name"), el("strong", null, [f("points")])]),
      ),
    ]),
    el("ul", "tourney-awards", [
      sec(
        "awards",
        el("li", null, [el("small", null, [f("award")]), f("name"), t(" +"), f("points")]),
      ),
    ]),
    el("ul", "tourney-moves", [
      sec(
        "moves",
        el(
          "li",
          null,
          [f("name"), sec("before", t(" "), f("before"), t(" →")), t(" "), f("after")],
          cls("tourney-move", "move"),
        ),
      ),
    ]),
  ),
  sec(
    "race",
    el("ol", "tourney-race", [
      sec(
        "rows",
        el(
          "li",
          null,
          [
            el("span", "tourney-rank", [f("rank")]),
            el("span", "tourney-race-name", [f("name")]),
            el("strong", null, [f("points")]),
            sec("needs_text", el("small", null, [f("needs_text")])),
          ],
          cls("tourney-race-row", "zone"),
        ),
      ),
    ]),
  ),
  sec("finalists", el("ul", "tourney-cards", [sec("cards", el("li", "tourney-card", CARD))])),
  sec(
    "champion",
    el("div", "tourney-portrait", [
      sec("photo_url", img("photo_url", "tourney-photo", [f("card.name")])),
      not("photo_url", sec("card", el("span", "tourney-initial", [f("initial")]))),
    ]),
    sec(
      "card",
      el("div", "tourney-champ", [
        el("p", "tourney-champ-title", [t("Champion")]),
        ...CARD.slice(1),
      ]),
    ),
  ),
];

export const TOURNEY_TEMPLATES: Readonly<Record<string, readonly TreeNode[]>> = {
  tournament: [
    el(
      "div",
      null,
      [
        el("p", "tourney-over", [f("session.tournament.name"), t(" · "), f("title")]),
        el("p", "tourney-head", [
          f("kicker"),
          sec("game_name", el("small", null, [f("game_name")])),
        ]),
        el("div", "tourney-body", PHASES),
        sec(
          "qr",
          el("figure", "qr", [img("image_url", "code"), el("figcaption", "caption", [f("label")])]),
        ),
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
    el("p", "kicker", [f("title")]),
    el("ul", "tourney-cards", [sec("cards", el("li", "tourney-card", CARD))]),
  ],
};
