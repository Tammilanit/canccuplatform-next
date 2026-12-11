/**
 * The tournament's default templates (#948; contracts/screen.md, The tournament's hero): its phase
 * on the whole stage as the plan draws each frame (plan-screen-phases.svg, sheets 24 and 27), and
 * the `tournament_progress` and `finalist_cards` widgets. A phase draws only its own section
 * (`content[kind]`), so one template holds all ten; tourney.css and tourney-moments.css lay each
 * out at 1920 × 1080, tourney-motion.ts deals the finalists and counts the numbers up.
 */
import type { TreeNode } from "./tree.js";
import { el, f, img, not, sec, t } from "./tree-build.js";

/** A class with a value in it: a template cannot branch on a value, the look can (tourney.css). */
const cls = (base: string, field: string, extra = "") => ({
  class: [t(`${extra}canccu-widget__${base} canccu-widget__${base}--`), f(field)],
});
const names = (field: string, part = "tourney-names"): TreeNode =>
  el("ul", part, [sec(field, el("li", null, [f("name")]))]);
const title = (...children: TreeNode[]) => el("h1", "tourney-title", children);
/** A number the look counts up from 0 as the phase comes in (tourney-motion.ts). */
const count = (field: string) => el("strong", "tourney-count", [f(field)]);
/** A bar in 5 % steps (tourney.css): `field` is 0–20. */
const fill = (field: string) =>
  sec(field, el("div", "tourney-track", [el("span", null, [], cls("tourney-fill", field))]));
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

/** A team or a side: its name and its people, in its colour (1–4, tourney.css). */
const TEAM: TreeNode = el(
  "li",
  null,
  [
    el("p", "tourney-team-name", [f("name")]),
    sec("room", el("p", "tourney-room", [t("Voice: "), f("room")])),
    names("members"),
  ],
  cls("tourney-team", "color"),
);

/** After Announce, who is not in voice yet and the room each joins (U22): a band at the foot. */
const VOICE: TreeNode = sec(
  "voice",
  el("div", "tourney-voice", [
    el("p", "tourney-voice-title", [t("Not in voice yet?")]),
    el("ul", null, [sec("people", el("li", null, [f("name"), sec("room", t(": "), f("room"))]))]),
  ]),
);

/** A bracket match: its sides with their games won, LIVE while it is played. */
const MATCH: TreeNode = el(
  "div",
  null,
  [
    sec("live", el("span", "tourney-live", [t("Live")])),
    sec(
      "teams",
      el(
        "p",
        null,
        [el("span", null, [f("name")]), sec("score", el("strong", null, [f("score")]))],
        cls("tourney-side-row", "won"),
      ),
    ),
    not("teams", el("p", "tourney-tbd", [f("label")])),
  ],
  cls("tourney-match", "state"),
);

const LIVE: TreeNode = sec(
  "live",
  sec(
    "bracket",
    title(t("Live · round "), f("round"), t(" of "), f("rounds")),
    el("div", "tourney-progress", [
      el("ol", "tourney-steps", [sec("steps", el("li", null, [], cls("tourney-step", "state")))]),
      el("p", "tourney-line", [f("done_text")]),
    ]),
    el("div", "tourney-rounds", [
      sec(
        "columns",
        el("div", "tourney-round", [
          el("p", "tourney-round-label", [f("label")]),
          sec("matches", MATCH),
        ]),
      ),
      sec(
        "final",
        el("div", "tourney-final", [
          el("p", "tourney-final-name", [t("The final")]),
          sec("teams", el("p", "tourney-final-team", [f("name")])),
          el("p", "tourney-final-line", [
            t("best of "),
            f("best_of"),
            sec("at_text", t(" · "), f("at_text")),
          ]),
        ]),
      ),
    ]),
  ),
  sec(
    "match_mode",
    title(f("kicker")),
    sec(
      "match",
      el("p", "tourney-lead", [f("label")]),
      el("ul", "tourney-teams", [sec("sides", TEAM)]),
    ),
    sec("lobby_room", el("p", "tourney-line", [t("Lobby: "), f("lobby_room")])),
  ),
  VOICE,
);

const BEFORE: TreeNode[] = [
  sec(
    "last_call",
    el("div", "tourney-split", [
      el("div", "tourney-main", [
        title(f("kicker")),
        el("p", "tourney-lead", [
          t("Sign-up closes in "),
          el("time", "tourney-countdown", [], { datetime: [f("closes_at")] }),
        ]),
        el("p", "tourney-here", [
          count("registered_count"),
          sec("places", el("span", null, [t(" of "), f("places"), t(" places taken")])),
          not("places", el("span", null, [t(" signed up")])),
        ]),
        fill("bar"),
      ]),
      sec(
        "qr",
        el("figure", "tourney-qr", [
          img("image_url", "code"),
          el("figcaption", "caption", [f("label")]),
        ]),
      ),
    ]),
  ),
  sec(
    "lobby",
    el("div", "tourney-split", [
      el("div", "tourney-main", [
        title(f("kicker")),
        sec(
          "here",
          el("p", "tourney-here", [count("count"), el("span", null, [t(" of "), f("of"), t(" here")])]), // prettier-ignore
        ),
        sec("signed_up", el("p", "tourney-here", [count("count"), el("span", null, [t(" signed up")])])), // prettier-ignore
        fill("bar"),
        // The hub's chip countdown (widget.ts): "6 min", and it goes once the teams are due.
        sec(
          "teams_at",
          el("p", null, [t("Teams in "), el("time", null, [], { class: [t("canccu-widget__chip-time")], datetime: [f("teams_at")] })], { class: [t("canccu-widget__chip canccu-widget__tourney-soon")] }), // prettier-ignore
        ),
        sec("room", el("p", "tourney-line", [t("Join "), f("name"), t(" in Discord")])),
      ]),
      sec(
        "waiting",
        el("div", "tourney-panel", [
          el("p", "tourney-panel-title", [t("Still missing")]),
          // Each name a row of its own, so the panel fits by the cascade (fit-profiles.ts, PANELS).
          el("ul", "tourney-names", [sec("missing", el("li", "row", [el("span", "name", [f("name")])]))]), // prettier-ignore
        ]),
      ),
    ]),
  ),
  sec("teams", title(f("kicker")), el("ul", "tourney-teams", [sec("teams", TEAM)]), VOICE),
  sec(
    "called",
    title(f("kicker")),
    sec(
      "matches",
      el("p", "tourney-lead", [f("label")]),
      el("ul", "tourney-teams", [sec("teams", TEAM)]),
    ),
    VOICE,
  ),
  LIVE,
  sec(
    "scoring",
    el("div", "tourney-split", [
      el("div", "tourney-main", [
        title(f("kicker")),
        el("p", "tourney-lead", [t("Scores are being settled")]),
        el("p", "tourney-dots", [el("span", null, []), el("span", null, []), el("span", null, [])], { "aria-hidden": [t("true")] }), // prettier-ignore
        el("ul", "tourney-scoring", [
          sec(
            "matches",
            el("li", null, [
              el("p", "tourney-scoring-match", [f("text")]),
              el("p", null, [f("state")], cls("tourney-tag", "state")),
            ]),
          ),
        ]),
        // Who sent the photo or clip playing behind (#951; the player draws it, tourney-footage.ts).
        sec("footage", el("p", "tourney-footage-by", [f("by")])),
      ]),
      sec(
        "board",
        el("div", "tourney-panel", [
          el("p", "tourney-panel-title", [t("Standings so far")]),
          el("ol", "tourney-standings", [
            sec(
              "rows",
              el("li", null, [
                el("span", "tourney-rank", [f("rank")]),
                el("span", "tourney-row-name", [f("name")]),
                el("strong", null, [f("points")]),
              ]),
            ),
          ]),
        ]),
      ),
    ]),
  ),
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
        el("p", "tourney-over", [f("session.tournament.name"), t(" · "), f("title")]),
        el("div", "tourney-body", [...BEFORE, ...AFTER]),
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
