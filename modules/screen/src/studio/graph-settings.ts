/**
 * The activity graph's settings with the selected box (design v8 sheet 16, "Activity graph"; #987):
 * what it shows, over what, as what, and each bar by its hour's top game. studio-graph.js writes
 * them to the first `activity_graph` entry of the box and shows the part only while the box lists one.
 */
import { attrs, html } from "@lanstage/ui";
import type { Html } from "@lanstage/ui";
import { MAX_WINDOW_HOURS, graphSettings } from "../compose/activity.js";
import type { Props } from "../compose/layouts.js";
import type { ViewContext } from "./views.js";
import { labelled, select } from "./widget-settings.js";

export const GRAPH_SETTINGS_EN = {
  "graph.title": "Activity graph",
  "graph.metric": "Shows",
  "graph.metric.online": "Online",
  "graph.metric.in_voice": "In voice",
  "graph.metric.messages": "Chat",
  "graph.metric.games": "Games played",
  "graph.window": "Over",
  "graph.window.24": "Last 24 h",
  "graph.window.event": "The whole event",
  "graph.window.custom": "Custom…",
  "graph.window_hint":
    "The whole event counts from the statistics' start on the Discord page, over its window.",
  "graph.hours": "Hours",
  "graph.hours_hint": "1 to 168 hours back from now.",
  "graph.type": "As",
  "graph.type.bars": "Bars",
  "graph.type.area": "Area",
  "graph.type.hour_by_day": "Hour by day",
  "graph.colour": "Colour each bar by the game most played that hour",
  "graph.colour_hint": "With the game's initials on the highest bars.",
} as const;

/** The box's graph settings, from its first `activity_graph` entry. */
export function graphPart(
  c: ViewContext,
  regionId: string,
  entries: readonly Record<string, unknown>[],
): Html {
  const { t } = c;
  const graph = entries.find((e) => e.widget === "activity_graph");
  const s = graphSettings((graph?.props ?? {}) as Props);
  const f = `lanstage-studio-r-${regionId}-graph`;
  const over = s.window === "event" ? "event" : s.window === 24 ? "24" : "custom";
  const hours = typeof s.window === "number" && s.window !== 24 ? s.window : undefined;
  const options = (key: string, values: readonly string[]): [string, string][] =>
    values.map((v) => [v, t(`graph.${key}.${v}` as keyof typeof GRAPH_SETTINGS_EN)]);
  return html`<fieldset
    class="lanstage-studio-wall"
    data-activity-graph
    ${attrs({ hidden: graph === undefined })}
  >
    <legend class="lanstage-overline">${t("graph.title")}</legend>
    <div class="lanstage-studio-row">
      ${labelled(`${f}-metric`, t("graph.metric"), select(`${f}-metric`, "graph_metric", s.metric, options("metric", ["online", "in_voice", "messages", "games"])))}${labelled(`${f}-type`, t("graph.type"), select(`${f}-type`, "graph_type", s.type, options("type", ["bars", "area", "hour_by_day"])))}
    </div>
    <div class="lanstage-studio-row">
      ${labelled(`${f}-window`, t("graph.window"), select(`${f}-window`, "graph_window", over, options("window", ["24", "event", "custom"])), t("graph.window_hint"))}${labelled(`${f}-hours`, t("graph.hours"), html`<input class="lanstage-input" type="number" min="1" max="${MAX_WINDOW_HOURS}" step="1" id="${f}-hours" name="graph_hours" ${attrs({ value: hours, placeholder: "48" })} />`, t("graph.hours_hint"))}
    </div>
    <div class="lanstage-field lanstage-field--check">
      <input
        class="lanstage-check"
        type="checkbox"
        id="${f}-colour"
        name="graph_colour"
        ${attrs({ checked: s.byGame })}
      />
      <label class="lanstage-field__label" for="${f}-colour">${t("graph.colour")}</label>
      <p class="lanstage-field__hint">${t("graph.colour_hint")}</p>
    </div>
  </fieldset>`;
}
