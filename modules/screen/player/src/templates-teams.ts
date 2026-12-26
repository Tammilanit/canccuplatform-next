/**
 * The tournament window's teams and called matches (#1089; frames r2-04 and 05), each team in its
 * colour with its people's voice discs: the sections templates-window.ts deals into its phases.
 */
import type { TreeNode } from "./tree.js";
import { el, f, sec, t, w } from "./tree-build.js";

/** A class with a value in it: a template cannot branch on a value, the look can. */
const cls = (base: string, field: string) => ({
  class: [t(`lanstage-widget__${base} lanstage-widget__${base}--`), f(field)],
});
const hidden = { "aria-hidden": [t("true")] };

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
export const TEAMS: TreeNode = sec(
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
    t(" "),
    w("window.legend_in"),
    t(" "),
    el("span", null, [], {
      class: [t("lanstage-widget__tw-voice lanstage-widget__tw-voice--out")],
      ...hidden,
    }),
    t(" "),
    w("window.legend_out"),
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
    sec(
      "room",
      el("p", "tw-side-room", [w("window.voice"), t(" "), el("strong", null, [f("room")])]),
    ),
  ],
  cls("tw-side", "color"),
);

/** Match called (05): the called matches two to a frame, frames dealt in turn; three steps. */
export const CALLED_FRAMES: TreeNode[] = [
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
    el("p", "tw-label", [w("window.what_now")]),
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
