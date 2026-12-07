// The views handed one by one to the main zone's Pulse in the default theme at 1080p: #919's
// widgets (handed-pops.mjs) and the tournament's phases on the hero (handed-tourney.mjs).
import { POP_DRAWN, POP_VIEWS, RAIL_HELD, withPops } from "./handed-pops.mjs";
import { TOURNEY_DRAWN, TOURNEY_VIEWS, withTourney } from "./handed-tourney.mjs";

export { RAIL_HELD };

export const EXTRA_VIEWS = [...POP_VIEWS, ...TOURNEY_VIEWS];

/** What each view draws before its shot (screens.mjs waits for it, as for NEW_VIEWS). */
export const EXTRA_DRAWN = { ...POP_DRAWN, ...TOURNEY_DRAWN };

export const withExtra = (view) => (POP_VIEWS.includes(view) ? withPops : withTourney)(view);
