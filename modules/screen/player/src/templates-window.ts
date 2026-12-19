/**
 * The tournament's window as the redesigned frames draw it (#1089; s1-redesign FINAL.md): last
 * call, lobby, teams, match called, the live cycle and scoring, each its own section of the
 * `tournament` template (templates-tourney.ts holds the frame and the phases after them). The
 * words come ready from compose (src/compose/tourney-window.ts); tourney-window.css lays each out
 * at 1920 × 1080 and scales it to the hero; tourney-motion.ts turns the live cycle's pages and the
 * called matches' frames, and counts the heat's time up.
 */
import type { TreeNode } from "./tree.js";
import { el, f, img, not, sec, t } from "./tree-build.js";

/** A class with a value in it: a template cannot branch on a value, the look can. */
const cls = (base: string, field: string) => ({
  class: [t(`lanstage-widget__${base} lanstage-widget__${base}--`), f(field)],
});
const hidden = { "aria-hidden": [t("true")] };
/** "Starts 23:00 · in 04:47": the absolute time first, then the countdown the player counts. */
const when = (label: string, text: string, target: string): TreeNode =>
  el("p", "tw-when", [
    t(`${label} `),
    el("strong", "tw-time", [f(text)]),
    // Its own box, so the player hides " · in" once the time has passed (widget.ts).
    el("span", "tw-in", [t(" · in "), el("time", "tw-time", [], { datetime: [f(target)] })]),
  ]);
/**
 * The bar of how long this view still stays (#1184, decision 3): inside the view's content, apart
 * from any countdown, full when the view opens and empty when it goes (`drain`, src/compose/arc.ts,
 * read as any bar: widget.ts, fillCountdowns). Absent where the view holds no long full screen.
 */
export const DRAIN: TreeNode = sec(
  "drain",
  el("span", "drain", [
    el("time", "bar", [el("time", "bar-end", [], { datetime: [f("end")] })], {
      datetime: [f("at")],
    }),
  ]),
);
/**
 * Where a moment's celebration effects play (#1184, r5-07): `fx.kinds` names them, hyphen-joined
 * ("confetti-sparkles"), `fx.from` when the moment began; the player draws them (fx.ts).
 */
export const FX: TreeNode = sec(
  "fx",
  el("time", null, [], {
    class: [t("lanstage-widget__fx lanstage-widget__fx--"), f("kinds")],
    datetime: [f("from")],
    "aria-hidden": [t("true")],
  }),
);
const avatar = (field = "initial") => el("span", "tw-avatar", [f(field)], hidden);

/** The last call (r2-02): the line, sign-up closing, the places, who is in, the QR on its card. */
const LAST_CALL: TreeNode = sec(
  "last_call",
  el("div", "tw-split", [
    el("div", "tw-main", [
      el("p", "tw-line", [f("line")]),
      sec("closes_text", when("Sign-up closes", "closes_text", "closes_at")),
      sec("points_text", el("p", "tw-note", [t("Everyone plays once · cup points: "), f("points_text")])), // prettier-ignore
      el("div", "tw-signed", [
        el("p", "tw-big-line", [el("strong", "tourney-count", [f("registered_count")]), t(" signed up")]), // prettier-ignore
        sec("left_text", el("p", "tw-left", [f("left_text")])),
      ]),
      // A section over a list repeats per item, so the list's box is guarded by a plain field.
      sec("left_text", el("ol", "tw-slots", [sec("slots", el("li", null, [], cls("tw-slot", "state")))])), // prettier-ignore
      not("slots", sec("bar", el("div", "tourney-track", [el("span", null, [], cls("tourney-fill", "bar"))]))), // prettier-ignore
      // The final stretch (r5-09c): every name already in, the grid stepping down as it grows.
      sec("everyone", el("div", null, [
        el("p", "tw-everyone-head", [t("Already in "), el("strong", null, [f("count")]), sec("left_text", el("span", "tw-left", [f("left_text")]))]), // prettier-ignore
        // The grid's last cell says how many more are in past what fits (the fit rule, #1286).
        el("ul", "tw-everyone-names", [sec("names", el("li", null, [avatar(), el("span", "tw-everyone-name", [f("name")])])), sec("more_text", el("li", "tw-everyone-more", [f("more_text")]))]), // prettier-ignore
      ], cls("tw-everyone", "size"))), // prettier-ignore
      // The view's own bar at the foot of its content, apart from sign-up's countdown (decision 3).
      DRAIN,
    ]),
    el("div", "tw-aside", [
      sec(
        "already",
        el("div", "tw-already", [
          el("p", "tw-label", [t("Already in")]),
          el("p", "tw-faces", [sec("people", avatar())]),
          el("p", "tw-already-names", [f("text")]),
        ]),
      ),
      sec(
        "qr",
        el("figure", "tw-qr", [
          el("span", "tw-qr-card", [img("image_url", "code")]),
          el("figcaption", "caption", [f("label")]),
          sec("hub", el("p", "tw-qr-hub", [t("or the hub: "), f("hub")])),
        ]),
      ),
    ]),
  ]),
);

/** Lobby open (r2-03a–d): who is here, the start, the voice room; who is missing in its box. */
const LOBBY: TreeNode = sec(
  "lobby",
  el("div", "tw-split", [
    el("div", "tw-main", [
      sec("here", el("p", "tw-big-line", [el("strong", "tourney-count", [f("count")]), t(" of "), f("of"), t(" here")])), // prettier-ignore
      sec("signed_up", el("p", "tw-big-line", [el("strong", "tourney-count", [f("count")]), t(" signed up")])), // prettier-ignore
      sec("bar", el("div", "tourney-track", [el("span", null, [], cls("tourney-fill", "bar"))])),
      sec("starts_text", when("Starts", "starts_text", "session.starts_at")),
      // "Teams in …" counts like the hub's chip, and goes with it at the start (widget.ts,
      // chip-time); none on a solo game.
      sec("teams_at", el("p", null, [t("Teams in "), el("time", "chip-time", [], { datetime: [f("teams_at")] })], { class: [t("lanstage-widget__tw-teams-at lanstage-widget__chip")] })), // prettier-ignore
      sec(
        "room",
        el("div", "tw-room", [
          el("p", "tw-room-title", [t("Join the voice room")]),
          el("p", "tw-room-name", [el("strong", null, [f("name")]), t(" in Discord")]),
        ]),
      ),
    ]),
    // Each name a row of its own, so the panel fits by the cascade (fit-profiles.ts, PANELS).
    sec(
      "waiting",
      el("div", "tourney-panel", [
        el("p", "tourney-panel-title", [t("Still missing "), el("strong", null, [f("count")])]),
        el("ul", "tourney-names", [sec("missing", el("li", "row", [el("span", "name", [f("name")])]))]), // prettier-ignore
      ]),
    ),
  ]),
);

/** A player's voice disc; the legend draws the same two looks. */
const VOICE: TreeNode = el("span", null, [], { ...cls("tw-voice", "voice"), ...hidden });

/**
 * A player's row on a team card: the voice disc, the nick, the cup standing. The row carries the
 * voice word too: not in voice tints the whole row red, which reads across the hall (#1109).
 */
const MEMBER: TreeNode = el(
  "li",
  null,
  [
    VOICE,
    el("span", "tw-nick", [f("name")]),
    sec("standing", el("span", "tw-standing", [f("standing")])),
  ],
  cls("tw-member", "voice"),
);

/** The teams (r2-04): a card each in its colour, a legend for the discs. */
const TEAMS: TreeNode = sec(
  "teams",
  el("ul", "tw-teams", [
    sec(
      "teams",
      el("li", null, [el("p", "tw-team-name", [f("name")]), el("ul", "tw-members", [sec("members", MEMBER)])], cls("tw-team", "color")), // prettier-ignore
    ),
  ]),
  el("p", "tw-legend", [
    el("span", null, [], {
      class: [t("lanstage-widget__tw-voice lanstage-widget__tw-voice--in")],
      ...hidden,
    }),
    t(" in your team's voice room "),
    el("span", null, [], {
      class: [t("lanstage-widget__tw-voice lanstage-widget__tw-voice--out")],
      ...hidden,
    }),
    t(" not in voice yet: join your team's room"),
  ]),
);

/** A called match's side: its name in its colour, its people, its voice room. */
const SIDE: TreeNode = el(
  "div",
  null,
  [
    el("p", "tw-team-name", [f("name")]),
    el("ul", "tw-people", [
      sec("members", el("li", null, [VOICE, f("name")], cls("tw-member", "voice"))),
    ]),
    sec("room", el("p", "tw-side-room", [t("Voice: "), el("strong", null, [f("room")])])),
  ],
  cls("tw-side", "color"),
);

/** Match called (05): the called matches two to a frame, frames dealt in turn; three steps. */
const CALLED_FRAMES: TreeNode[] = [
  el("ul", "tw-frames", [
    sec(
      "frames",
      el("li", "tw-frame", [
        sec(
          "matches",
          el("div", "tw-match", [
            el("p", "tw-label", [f("label")]),
            el("div", "tw-versus", [sec("teams", SIDE)]),
          ]),
        ),
      ]),
    ),
  ]),
  el("div", "tw-steps", [
    el("p", "tw-label", [t("What to do now")]),
    el("ol", null, [
      sec(
        "steps",
        el("li", null, [
          el("span", "tw-step-n", [f("n")]),
          el("strong", null, [f("text")]),
          sec("hint", el("span", "tw-hint", [t("· "), f("hint")])),
        ]),
      ),
    ]),
  ]),
];

/** Rows of the race or the standings: rank, avatar, the bar with the name, the marker, points. */
const raceRows = (field: string): TreeNode =>
  el("ol", "tw-race", [
    sec(
      field,
      el(
        "li",
        null,
        [
          el("span", "tw-rank", [f("rank")]),
          avatar(),
          el("span", "tw-lane", [
            el("span", null, [f("name")], { class: [t("lanstage-widget__tw-bar-name lanstage-widget__tw-bar lanstage-widget__tw-bar--"), f("bar")] }), // prettier-ignore
            sec("trend", el("span", "tw-trend", [el("span", null, [], { ...cls("tw-trend-mark", "dir"), ...hidden }), f("by")])), // prettier-ignore
          ]),
          el("strong", "tw-points", [f("points")]),
        ],
        cls("tw-race-row", "zone"),
      ),
    ),
  ]);
const RACE: TreeNode[] = [
  raceRows("in_rows"),
  el("p", "tw-cut", [f("cut_label")]),
  raceRows("out_rows"),
];

/**
 * The bracket page: the rounds the engine has, as the bracket widget draws them (tourney-live.css),
 * and the last round apart as the final's card (compose takes it out of `columns`).
 */
const BRACKET_PAGE: TreeNode = el("div", "tourney-rounds", [
  sec(
    "columns",
    el("div", "tourney-round", [
      el("p", "tourney-round-label", [f("label")]),
      sec(
        "matches",
        el("div", null, [sec("teams", el("p", null, [el("span", null, [f("name")]), sec("score", el("strong", null, [f("score")]))], { class: [t("lanstage-widget__tourney-side-row lanstage-widget__tourney-side-row--"), f("won")] }))], cls("tourney-match", "state")), // prettier-ignore
      ),
    ]),
  ),
  sec(
    "final",
    el("div", "tourney-final", [
      el("p", "tourney-final-name", [t("The final")]),
      sec("teams", el("p", "tourney-final-team", [f("name")])),
      el("p", "tourney-final-line", [t("best of "), f("best_of"), sec("at_text", t(" · "), f("at_text"))]), // prettier-ignore
    ]),
  ),
]);

/**
 * A page's own head in place of the session's (r4-06c, 06d): its chip and line; the look hides the
 * window's head while the page is on.
 */
const pageHead = (chip: string): TreeNode =>
  sec("over_text", el("div", "tw-page-head", [el("p", "tw-chip", [t(chip)]), el("p", "tourney-over", [f("over_text")])])); // prettier-ignore
/** "Juno needs 2 points to take 4th back · 3 sessions left" (r4-06c). */
const TIP: TreeNode = sec(
  "tip",
  el("p", "tw-tip", [f("name"), t(" needs "), el("strong", null, [f("points_text")]), t(" "), f("goal"), sec("left_text", t(" · "), f("left_text"))]), // prettier-ignore
);

/** The live cycle's pages (06a–d), one shown at a time by the clock (tourney-motion.ts). */
const PAGE: TreeNode = el(
  "li",
  null,
  [
    sec(
      "now",
      // Its own head (06a): the live chip and the name, the heat's time top right; under them the
      // cup line, the heat's bar and its end. The look hides the window's head while it is on.
      el("div", "tw-now-head", [
        el("div", "tw-now-title", [el("p", "tw-chip", [t("Live")]), el("p", "tw-heading", [f("heading")])]), // prettier-ignore
        el("div", "tw-heat", [
          el("p", "tw-heat-label", [t("Heat time")]),
          el("time", "tw-elapsed", [], { datetime: [f("started_at")] }),
        ]),
      ]),
      el("div", "tw-now-line", [
        el("p", "tourney-over", [f("over_text")]),
        // A bar a heat long up to its end (widget.ts: the span in the class).
        sec("bar_span", el("time", null, [], { class: [t("lanstage-widget__bar lanstage-widget__tw-heat-bar lanstage-widget__bar--"), f("bar_span")], datetime: [f("ends_at")] })), // prettier-ignore
        sec("ends_text", el("p", "tw-ends", [f("ends_text")])),
      ]),
      el("ul", "tw-players", [
        sec("players", el("li", null, [avatar(), el("p", "tw-nick", [f("name")]), sec("standing", el("p", "tw-standing", [t("cup "), f("standing")]))])), // prettier-ignore
      ]),
      sec("stake_text", el("p", "tw-stake", [el("strong", null, [t("At stake: ")]), f("stake_text"), sec("stake_tail", el("span", "tw-stake-tail", [t(" · "), f("stake_tail")]))])), // prettier-ignore
    ),
    sec("bracket", BRACKET_PAGE),
    sec("race", pageHead("Race to the final"), ...RACE, TIP),
    // The evening's footage (q7): the player draws the photo or clip in this card (tourney-footage.ts).
    // Its slot, for its turns (tourney-motion.ts): a template holds no data- attribute.
    sec("footage", el("div", "tw-shot", [el("p", "tourney-footage-by", [f("by")]), el("time", "tw-shot-since", [], { datetime: [f("since")] }), el("time", "tw-shot-until", [], { datetime: [f("until")] })])), // prettier-ignore
    sec(
      "next",
      pageHead("Next up"),
      el("ol", "tw-next", [
        sec(
          "rows",
          el("li", null, [
            el("span", null, [f("at_text")], cls("tw-next-at", "approx")),
            el("p", "tw-next-title", [f("title"), sec("line", el("span", "tw-next-line", [f("line")]))]), // prettier-ignore
            el("p", "tw-next-where", [f("where"), el("span", "tw-next-line", [f("note")])]),
          ]),
        ),
      ]),
    ),
    el("div", "tw-footer", [
      el("p", "tw-label", [f("footer")]),
      el("span", "tw-progress", [], hidden),
      el("span", "tw-dots", [sec("dots", el("span", null, [], cls("tw-dot", "state")))], hidden),
    ]),
  ],
  cls("tw-page", "kind"),
);

const LIVE: TreeNode = sec(
  "live",
  not("breaking", el("ul", "tw-cycle", [sec("cycle", PAGE)])),
  sec("breaking", ...CALLED_FRAMES),
);

/** Scoring (r2-07): Match over on one line, each match's state, the footage card, the standings. */
const SCORING: TreeNode = sec(
  "scoring",
  el("div", "tw-split", [
    el("div", "tw-main", [
      el("p", "tw-over", [t("Match over")]),
      el("p", "tw-settling", [t("Scores are being settled"), el("span", "tourney-dots", [el("span", null, []), el("span", null, []), el("span", null, [])], hidden)]), // prettier-ignore
      el("ul", "tw-states", [
        sec(
          "states",
          el("li", null, [
            el("span", "tw-label", [f("label")]),
            el("span", "tw-state-text", [f("text")]),
            el("span", null, [f("state_text")], cls("tw-state", "state")),
          ]),
        ),
      ]),
      // The approved photo or clip is drawn in this card by the player (tourney-footage.ts).
      sec("footage", el("div", "tw-footage", [el("p", "tw-label", [t("Meanwhile · from the hall")]), el("p", "tourney-footage-by", [f("by")])])), // prettier-ignore
    ]),
    sec(
      "standings",
      el("div", "tw-standings", [
        el("p", "tourney-panel-title", [t("Standings so far")]),
        el("p", "tw-note", [t("top "), f("final_size"), t(" to the final")]),
        ...RACE,
      ]),
    ),
  ]),
);

export const WINDOW_PHASES: TreeNode[] = [
  LAST_CALL,
  LOBBY,
  TEAMS,
  sec("called", ...CALLED_FRAMES),
  LIVE,
  SCORING,
];
