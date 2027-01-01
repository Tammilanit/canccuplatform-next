/**
 * The small box of the mini tourney (#1730; the drawings box-sign-up, box-full, box-live,
 * box-to-play, box-three-matches and box-champions): how to join, full, the road and the matches,
 * the champions. The teams, rounds and names are the view-model's; THE FINALS' look is
 * finals.css on top. It reads only the fields contracts/screen.md documents for `finals`.
 */
import type { TreeNode } from "./tree.js";
import { el, f, sec, t, w } from "./tree-build.js";

const cls = (base: string, field: string): Record<string, TreeNode[]> => ({
  class: [t(`lanstage-widget__${base} lanstage-widget__${base}--`), f(field)],
});

// The command as typed, in its own box (the tree has no `code` element).
const CODE: TreeNode = el("span", "finals-code", [w("finals.command")]);

const step = (n: string, words: TreeNode[]): TreeNode =>
  el("li", "finals-step", [el("span", "finals-n", [t(n)]), el("span", "finals-do", words)]);

const SIGNUP = sec(
  "signup",
  el("p", "finals-title", [w("finals.want")]),
  el("ol", "finals-steps", [
    step("1", [w("finals.step.discord")]),
    step("2", [w("finals.step.type"), t(" "), CODE]),
    step("3", [w("finals.step.register")]),
  ]),
  el("p", "finals-note", [w("finals.no_team")]),
  el("p", "finals-chip", [f("places_text")]),
);

const FULL = sec(
  "full",
  el("p", "finals-title", [w("finals.full")]),
  el("p", "finals-line", [w("finals.waiting")]),
  el("p", "finals-note", [w("finals.stay_close")]),
  el("p", "finals-line", [w("finals.reserve"), t(" "), CODE]),
  el("p", "finals-chip", [f("count_text")]),
);

// The road: one bar per step, its name under it (only the present one's with more than five).
const ROAD = el("ol", "finals-road", [
  sec(
    "road",
    el("li", null, [sec("named", el("span", "finals-road-name", [f("name")]))], cls("finals-road-step", "step")), // prettier-ignore
  ),
]);

// A match as a column: its number (and "to play" while open, where it has room on the heading's
// line: finals-fit.ts), then its teams in their marks.
const MATCH = el("div", "finals-match", [
  el("p", "finals-match-label", [f("label"), sec("note", el("span", "finals-match-note", [t(" · "), f("note")]))]), // prettier-ignore
  el("ol", "finals-teams", [
    sec(
      "teams",
      el("li", null, [el("span", "finals-team-name", [f("name")]), sec("mark_text", el("span", "finals-mark", [f("mark_text")]))], cls("finals-team", "mark")), // prettier-ignore
    ),
  ]),
]);

const PLAYING = sec(
  "playing",
  el("p", "finals-title", [f("title")]),
  ROAD,
  el("div", "finals-matches", [sec("matches", MATCH)]),
  sec("through", el("p", "finals-through", [f("text")])),
  sec("legend", el("p", "finals-legend", [el("span", "finals-legend-gold", [f("gold")]), t(" "), el("span", "finals-legend-white", [f("white")])])), // prettier-ignore
);

const CHAMPIONS = sec(
  "champions",
  el("p", "finals-champ", [el("span", "finals-cup", [], { "aria-hidden": [t("true")] }), el("span", "finals-champ-name", [f("team")])]), // prettier-ignore
  el("p", "finals-players", [f("players_text")]),
  el("p", "finals-season", [f("season")]),
  el("p", "finals-chip", [w("finals.champions")]),
);

export const FINALS_TEMPLATES: Readonly<Record<string, readonly TreeNode[]>> = {
  finals: [
    // THE FINALS' own ground, under everything: no theme restyles it (finals.css).
    el("span", "finals-ground", [], { "aria-hidden": [t("true")] }),
    el(
      "div",
      null,
      [
        el("p", "finals-head", [el("span", "finals-brand", [w("finals.head")]), t(" "), el("span", "finals-kicker", [f("kicker")])]), // prettier-ignore
        SIGNUP,
        FULL,
        PLAYING,
        CHAMPIONS,
      ],
      cls("finals", "state"),
    ),
  ],
};
