// The zone editor's activity graph settings (contracts/screen.md, Widgets: `activity_graph`;
// src/studio/graph-settings.ts; #987), split from studio-zone.js as the photo wall's are.

/** The part shows while the box lists an activity graph. */
export function showGraph(r, entries) {
  const part = r.querySelector("[data-activity-graph]");
  if (part) part.hidden = !entries.some((e) => e.widget === "activity_graph");
}

/**
 * The box's entries with the graph's settings on the box's first `activity_graph` entry: only the props that
 * differ from the defaults (src/compose/activity.ts, graphSettings), so an untouched graph saves
 * none. A custom window with no valid hours saves none either: the graph would draw 24 hours.
 */
export function withGraph(r, entries) {
  const part = r.querySelector("[data-activity-graph]");
  if (!part) return entries;
  const value = (name) => part.querySelector(`[name=${name}]`).value;
  const hours = Number(value("graph_hours"));
  const custom = Number.isInteger(hours) && hours >= 1 && hours <= 168 ? hours : null;
  const over = value("graph_window");
  const window = over === "event" ? "event" : over === "custom" ? custom : null;
  const colour = part.querySelector("[name=graph_colour]").checked;
  // The part reads the first `activity_graph` entry (graph-settings.ts), so it writes only there:
  // a later, different graph of the box keeps its own props.
  const first = entries.findIndex((e) => e.widget === "activity_graph");
  return entries.map((e, i) => {
    if (i !== first) return e;
    const props = { ...(e.props || {}) };
    for (const key of ["metric", "window", "type", "colour"]) Reflect.deleteProperty(props, key);
    if (value("graph_metric") !== "online") props.metric = value("graph_metric");
    if (window !== null && window !== 24) props.window = window;
    if (value("graph_type") !== "bars") props.type = value("graph_type");
    if (colour) props.colour = "top_game";
    const next = { ...e, props };
    if (Object.keys(props).length === 0) delete next.props;
    return next;
  });
}
