// The views handed one by one to the main zone's Pulse in the default theme at 1080p: #919's
// widgets (handed-pops.mjs), the tournament's phases on the whole stage (handed-tourney.mjs) and
// the evening's stories in the hero and the rail (handed-show.mjs, #950).
import { POP_DRAWN, POP_VIEWS, RAIL_HELD as POPS_HELD, withPops } from "./handed-pops.mjs";
import { SHOW_CHECKS, SHOW_DRAWN, SHOW_VIEWS, withShow } from "./handed-show.mjs";
import { TOURNEY_CHECKS, TOURNEY_DRAWN, TOURNEY_VIEWS, withTourney } from "./handed-tourney.mjs";
import { TOURNEY_HERO_CHECKS, TOURNEY_HERO_DRAWN } from "./handed-tourney-hero.mjs";
import { FRAME_CHECKS } from "./redesign-frames.mjs";
import { PVB_CHECKS, PVB_DRAWN, PVB_RAIL_HELD } from "./pvb-shots.mjs";
import { REDESIGN_CHECKS } from "./redesign-shots.mjs";
import { LONE_VIEWS, VIEW as RUN_OF_SHOW_VIEW, runOfShowFilled } from "./hero-run-of-show.mjs";
import { VIEW as AMBIENT_SLIDE, slideWhole } from "./ambient-slide.mjs";

/** Views whose rail is held or hidden: no wait for it to fill (a takeover hides it, #983). */
export const RAIL_HELD = [...POPS_HELD, ...TOURNEY_VIEWS, ...SHOW_VIEWS, ...PVB_RAIL_HELD];

export const EXTRA_VIEWS = [...POP_VIEWS, ...TOURNEY_VIEWS, ...SHOW_VIEWS];

/** What each view draws before its shot (screens.mjs waits for it, as for NEW_VIEWS). */
export const EXTRA_DRAWN = { ...POP_DRAWN, ...TOURNEY_DRAWN, ...TOURNEY_HERO_DRAWN, ...SHOW_DRAWN, ...PVB_DRAWN }; // prettier-ignore

/** What each view checks once it has settled, before its shot. */
export const EXTRA_CHECKS = {
  ...TOURNEY_CHECKS,
  ...TOURNEY_HERO_CHECKS,
  ...SHOW_CHECKS,
  ...REDESIGN_CHECKS,
  ...FRAME_CHECKS,
  ...PVB_CHECKS,
  [RUN_OF_SHOW_VIEW]: runOfShowFilled,
  ...Object.fromEntries(Object.keys(LONE_VIEWS).map((view) => [view, runOfShowFilled])),
  [AMBIENT_SLIDE]: slideWhole,
};

/** A handed view; the evening's stories in `lang`, as compose says them (#1648). */
export const withExtra = (view, lang = "en") =>
  POP_VIEWS.includes(view) ? withPops(view) : SHOW_VIEWS.includes(view) ? withShow(view, lang) : withTourney(view); // prettier-ignore
