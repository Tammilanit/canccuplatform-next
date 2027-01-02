/**
 * Finals' news cards in the main spot (#1723; the drawings card-new-season, card-teams,
 * card-result, card-round-done, card-finalists and card-final-game): Moments' `finals_card`
 * claim, filled by Screen (finals-card.ts). One card, six kinds; THE FINALS' look is
 * finals-card.css on the small box's ground and colours. It reads only the fields
 * contracts/screen.md documents for `finals_card`.
 */
import type { TreeNode } from "./tree.js";
import { el, f, sec, t, w } from "./tree-build.js";

const cls = (base: string, field: string): Record<string, TreeNode[]> => ({
  class: [t(`lanstage-widget__${base} lanstage-widget__${base}--`), f(field)],
});

const NAME = el("span", "finals-card-name", [f("name")]);
const PLAYERS = el("span", "finals-card-players", [f("players_text")]);
const ROW = el("li", "finals-card-row", [NAME, PLAYERS]);
const BIG = el("li", "finals-card-big-row", [el("span", "finals-card-team", [NAME, PLAYERS]), sec("wins", el("span", "finals-card-score", [f("wins")]))]); // prettier-ignore
const label = (field: string) => el("p", "finals-card-label", [f(field)]);
const note = (field: string) => sec(field, el("p", "finals-card-note", [f(field)]));

// A match as a column (a page when they do not all fit: finals-card-fit.ts).
const MATCH = el("div", "finals-card-match", [
  label("label"),
  note("note"),
  el("ol", "finals-card-rows", [sec("teams", ROW)]),
]);

const OPEN = sec(
  "open",
  el("p", "finals-card-title", [f("title")]),
  el("p", "finals-card-sub", [w("finals.card.teams_of")]),
  el("div", "finals-card-join", [
    el("div", "finals-card-count", [
      el("p", null, [el("span", "finals-card-signed", [f("signed_up")]), el("span", "finals-card-cap", [f("capacity")])], cls("finals-card-bar", "level")), // prettier-ignore
      el("p", "finals-card-left", [f("places_text")]),
    ]),
    el("div", "finals-card-how", [
      el("p", "finals-card-sub", [w("finals.card.in_discord")]),
      el("p", "finals-card-command", [w("finals.command")]),
      el("p", "finals-card-sub", [w("finals.card.tap_register")]),
    ]),
  ]),
);

const DRAWN = sec(
  "drawn",
  el("p", "finals-card-title", [f("title")]),
  el("div", "finals-card-matches", [sec("matches", MATCH)]),
  note("left_out"),
);

const RESULT = sec(
  "result",
  label("label"),
  note("round"),
  sec("winner", el("div", "finals-card-winner", [el("p", "finals-card-wins", [f("name")]), el("p", "finals-card-players", [f("players_text")])])), // prettier-ignore
  sec("where", el("p", "finals-card-where", [f("where")])),
  sec("also", el("p", "finals-card-also", [f("also")])),
  note("still"),
);

const RESULT_ROW = el("li", null, [NAME, sec("mark_text", el("span", "finals-card-mark", [f("mark_text")]))], cls("finals-card-result", "mark")); // prettier-ignore

const ROUND_DONE = sec(
  "round_done",
  el("div", "finals-card-columns", [
    el("div", "finals-card-col", [
      label("done"),
      sec("legend", el("p", "finals-card-note", [f("gold"), t(" "), f("white")])),
      el("div", "finals-card-results", [sec("results", el("div", "finals-card-match", [label("label"), el("ol", "finals-card-rows", [sec("teams", RESULT_ROW)])]))]), // prettier-ignore
    ]),
    el("div", "finals-card-col", [
      sec("next", label("next")),
      note("next_note"),
      el("div", "finals-card-matches", [sec("matches", el("div", "finals-card-match", [label("label"), el("ol", "finals-card-rows", [sec("teams", ROW)])]))]), // prettier-ignore
    ]),
  ]),
);

const FINALISTS = sec(
  "finalists",
  el("p", "finals-card-title", [f("title")]),
  el("p", "finals-card-sub", [f("sub")]),
  el("ol", "finals-card-big", [sec("teams", BIG)]),
);

const SERIES = sec(
  "series",
  label("title"),
  note("sub"),
  el("ol", "finals-card-big", [sec("teams", BIG)]),
);

export const FINALS_CARD_TEMPLATES: Readonly<Record<string, readonly TreeNode[]>> = {
  finals_card: [
    // The small box's own ground (finals.css): no theme restyles THE FINALS' look.
    el("span", "finals-ground", [], { "aria-hidden": [t("true")] }),
    el(
      "div",
      null,
      [
        el("p", "finals-card-head", [
          el("span", "finals-card-brand", [el("span", "finals-brand", [w("finals.head")]), t(" "), el("span", "finals-kicker", [f("kicker")])]), // prettier-ignore
          // "1 / 2" while the matches take pages, drawn from the fit's attributes (finals-card-fit.css).
          el("span", "finals-card-page", []),
          el("span", "finals-card-chip", [f("chip")]),
        ]),
        OPEN,
        DRAWN,
        RESULT,
        ROUND_DONE,
        FINALISTS,
        SERIES,
      ],
      cls("finals-card", "kind"),
    ),
  ],
};
