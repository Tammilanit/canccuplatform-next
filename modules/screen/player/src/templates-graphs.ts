/**
 * The graphs' default templates (templates.ts): "Today in numbers"' bars and the activity graph as
 * sheet 16 draws it (#987): bars, bars closed up over days, an area, hour by day and each bar in
 * the colour of its hour's top game. A template has no styles and no branches, so the graph's
 * shape, each bar's level, the level it rises from and its game's colour travel in classes, and
 * the look draws them (graphs.css, director.css); a part a view leaves out draws nothing.
 */
import type { TreeNode } from "./tree.js";
import { el, f, sec, t, w } from "./tree-build.js";

const HIDDEN = { "aria-hidden": [t("true")] };

/**
 * A graph's hours as bars: each bar's height out of 10 against the scale's top travels in its
 * class, and the look spaces the scale's gridlines evenly from the top down to 0 (director.css).
 * The scale and the hours are hidden from a reader: each bar's own label already says its hour
 * and its count. The hours are a row of their own, one cell per bar, not inside the bars: text
 * inside a bar stands on its colour for the readability check and in the tree, though it is drawn
 * under the base. `bar` adds to each bar's class, `rows` more rows over the bars.
 */
const graph = (cls: TreeNode[], bar: TreeNode[], rows: TreeNode[] = []): TreeNode =>
  el("div", null, [
    el("div", "scale", [sec("scale", el("span", "gridline", [f("value")]))], HIDDEN),
    el("div", "hours", [sec("points", el("span", "hour", [f("tick_text")]))], HIDDEN),
    ...rows,
    sec(
      "points",
      el("span", null, [], {
        class: [t("lanstage-widget__point lanstage-widget__point--"), f("level"), ...bar],
        "aria-label": [f("time_text"), t(": "), f("value")],
      }),
    ),
  ], { class: cls }); // prettier-ignore

export const GRAPH: TreeNode = graph([t("lanstage-widget__graph")], []);

/**
 * The activity graph's bars or area: its `shape` (`bars`, `dense`, `area`) in the graph's class;
 * per bar its game's colour (1–5); per column of the area the level it rises from (the point
 * before it). A legend game's initials stand over its highest bar in a row of their own, one cell
 * per bar lifted to its bar's level, as the hours are under them: text inside a bar would stand
 * on the bar's colour for the readability check.
 */
const ACTIVITY_BARS = graph(
  [t("lanstage-widget__graph lanstage-widget__graph--"), f("shape")],
  [t(" lanstage-widget__point--game-"), f("game"), t(" lanstage-widget__point--from-"), f("from")],
  [
    el(
      "div",
      "marks",
      [
        sec(
          "points",
          el("span", null, [sec("initial", el("em", "initial", [f("initial")]))], {
            class: [t("lanstage-widget__mark lanstage-widget__mark--"), f("level")],
          }),
        ),
      ],
      HIDDEN,
    ),
  ],
);

/** The legend under bars coloured by top game: each game's name in its colour. */
const LEGEND = el(
  "div",
  "legend",
  [
    sec(
      "games",
      el("span", null, [f("name")], {
        class: [t("lanstage-widget__legend-game lanstage-widget__legend-game--"), f("colour")],
      }),
    ),
  ],
  HIDDEN,
);

/**
 * Hour by day: a row a day, its weekday and a cell an hour, darker the busier (`level` 0–10), the
 * busiest ringed (`peak`), the hours to come faint (`ahead`), an hour without counts `none`.
 */
const HEAT = el("div", "heat", [
  sec(
    "days",
    el("div", "day", [
      el("span", "day-name", [f("day_text")]),
      sec(
        "cells",
        el("span", null, [], {
          class: [
            t("lanstage-widget__cell lanstage-widget__cell--"),
            f("level"),
            t(" lanstage-widget__cell--"),
            f("state"),
          ],
        }),
      ),
    ]),
  ),
  el("div", "heat-hours", ["00", "06", "12", "18", "24"].map((h) => el("span", null, [t(h)])), HIDDEN), // prettier-ignore
]);

/**
 * The label, and its peak or busiest hour where the graph says one; the day's 24-hour peak is
 * Right now's (#918), so the plain bars carry none.
 */
export const ACTIVITY_GRAPH: TreeNode[] = [
  el("div", "head", [el("p", "title", [f("label")]), sec("meta", el("p", "meta", [f("meta")]))]),
  sec("collecting", el("p", "collecting", [w("graph.collecting")])),
  ACTIVITY_BARS,
  LEGEND,
  HEAT,
];
