// A tournament box's tie to one tournament (contracts/screen.md, `props.tournament_id`;
// src/studio/tourney-settings.ts; #1495), split from studio-zone.js as the graph's is.

/** The widgets a pin ties (src/studio/tourney-settings.ts, TOURNEY_WIDGETS). */
const TOURNEY = new Set(["leaderboard", "bracket", "tournament_progress", "finalist_cards"]);

/** The part shows while the box lists a tournament widget. */
export function showTourney(r, entries) {
  const part = r.querySelector("[data-tourney-pin]");
  if (part) part.hidden = !entries.some((e) => TOURNEY.has(e.widget));
}

/**
 * The box's entries with the tie on every tournament entry, so its standings and its progress
 * show the same tournament; following the most important one saves no prop.
 */
export function withTourney(r, entries) {
  const part = r.querySelector("[data-tourney-pin]");
  if (!part) return entries;
  const pin = part.querySelector("[name=tourney_pin]").value;
  return entries.map((e) => {
    if (!TOURNEY.has(e.widget)) return e;
    const props = { ...(e.props || {}) };
    Reflect.deleteProperty(props, "tournament_id");
    if (pin !== "") props.tournament_id = pin;
    const next = { ...e, props };
    if (Object.keys(props).length === 0) delete next.props;
    return next;
  });
}
