// The views handed one by one to the main zone's Pulse in the default theme at 1080p: #919's
// widgets (handed-pops.mjs) and the tournament's phases on the whole stage (handed-tourney.mjs).
import { POP_DRAWN, POP_VIEWS, RAIL_HELD as POPS_HELD, withPops } from "./handed-pops.mjs";
import { TOURNEY_DRAWN, TOURNEY_VIEWS, noCutText, withTourney } from "./handed-tourney.mjs";

/** Views whose rail is held or hidden: no wait for it to fill (a takeover hides it, #983). */
export const RAIL_HELD = [...POPS_HELD, ...TOURNEY_VIEWS];

export const EXTRA_VIEWS = [...POP_VIEWS, ...TOURNEY_VIEWS];

/** What each view draws before its shot (screens.mjs waits for it, as for NEW_VIEWS). */
export const EXTRA_DRAWN = { ...POP_DRAWN, ...TOURNEY_DRAWN };

/** What each view checks once it has settled, before its shot. */
export const EXTRA_CHECKS = Object.fromEntries(TOURNEY_VIEWS.map((v) => [v, noCutText]));

export const withExtra = (view) => (POP_VIEWS.includes(view) ? withPops : withTourney)(view);
