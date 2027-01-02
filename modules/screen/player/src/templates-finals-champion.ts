/**
 * The Finals champions on the whole screen (#1724; the drawing champions.jpg): Moments'
 * `finals_champion` claim, filled by Screen (finals-champion.ts). THE FINALS' head over a gold
 * card with the cup, the team, "Champions of" the season and its three players, the bar of the
 * hold under it and the tournament's champion's effects over it all (`fx`, `drain`: the same parts
 * as the tournament's champion, templates-window.ts). Its look is finals-champion.css; its fit is
 * the news cards' (finals-card-fit.ts: whole steps down, never under the meta step). It reads only
 * the fields contracts/screen.md documents for `finals_champion`.
 */
import type { TreeNode } from "./tree.js";
import { el, f, sec, t, w } from "./tree-build.js";
import { DRAIN, FX } from "./templates-window.js";

const hidden = { "aria-hidden": [t("true")] };

export const FINALS_CHAMPION_TEMPLATES: Readonly<Record<string, readonly TreeNode[]>> = {
  finals_champion: [
    el("span", "finals-champion-ground", [], hidden),
    // On the red ground, behind the card, as the drawing's confetti (the layer's z-index, fx.css).
    FX,
    el(
      "div",
      null,
      [
        el("p", "finals-champion-head", [el("span", "finals-brand", [w("finals.head")]), t(" "), el("span", "finals-kicker", [f("kicker")])]), // prettier-ignore
        el("div", "finals-champion-card", [
          // A gold cup, drawn (finals.css): no emoji font on a kiosk.
          el("span", "finals-cup", [], hidden),
          el("p", "finals-champion-team", [f("team")]),
          el("p", "finals-champion-sub", [f("sub")]),
          el("ol", "finals-champion-players", [sec("players", el("li", null, [f("name")]))]),
        ]),
        DRAIN,
      ],
      // The news cards' class too: their fit steps this one down as it steps them (#1723).
      { class: [t("lanstage-widget__finals-card lanstage-widget__finals-champion")] },
    ),
  ],
};
