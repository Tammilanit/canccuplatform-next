// The tournament's window at the hero's size (#1089): each window phase in the layout's own hero
// box, on the Pulse and on the Dashboard (its hero grown to 8 × 10 with two boxes beside it, as
// pool-shots.mjs hands the four-box Dashboard), as the takeover rule places the story once its hot
// minute is over or while an announcement or a food update sits beside it (src/compose/tourney.ts,
// zone-claims.ts). The same fit check as on the whole stage: no line cut, nothing past the box.
import {
  FOOTAGE_PATH,
  noCutText,
  serveFootage,
  WINDOW_KINDS,
  withTourney,
} from "./handed-tourney.mjs";
import { POOL_BOXES, withBoxes } from "./pool-shots.mjs";

const LAYOUTS = ["pulse", "dashboard"];
const look = (kind) => kind.replace("_", "-");
const viewOf = (kind, layout) => `${layout}-tourney-hero-${look(kind)}`;
/** The box that holds the story: the hero, whatever the layout calls it. */
const SCOPE = ".lanstage-region:has(> .lanstage-widget--tournament)";

const ALL = WINDOW_KINDS.flatMap((kind) => LAYOUTS.map((layout) => [kind, layout]));

/** Each view and its layout, for screens.mjs's layout shots (screen-views.mjs). */
export const TOURNEY_HERO_VIEWS = ALL.map(([kind, layout]) => [viewOf(kind, layout), layout]);

export const TOURNEY_HERO_HANDS = Object.fromEntries(
  ALL.map(([kind, layout]) => [
    viewOf(kind, layout),
    layout === "dashboard"
      ? (s) => withTourney(`tourney-${look(kind)}`, undefined, kind, "hero")(withBoxes(s, POOL_BOXES[4], 2)) // prettier-ignore
      : withTourney(`tourney-${look(kind)}`, undefined, kind, "hero"),
  ]),
);

export const TOURNEY_HERO_DRAWN = Object.fromEntries(
  ALL.map(([kind, layout]) => [viewOf(kind, layout), `${SCOPE} .lanstage-widget__tourney--${look(kind)}`]), // prettier-ignore
);

export const TOURNEY_HERO_CHECKS = Object.fromEntries(
  ALL.map(([kind, layout]) => [viewOf(kind, layout), (page) => noCutText(page, SCOPE)]),
);

/**
 * The evening's footage spotlit in the Pulse's hero between sessions (q7, src/compose/tourney-spot.ts):
 * the team photo at the footage's path, its sender in the head.
 */
const SPOT_VIEW = "pulse-tourney-hero-footage";
const spot = (s) => {
  const content = {
    kind: "footage", look: "footage", hype: "after", kicker: "From the hall",
    over_text: "Photos and clips from tonight's sessions", heading: "Photo sent by Nova, with Kestrel and Juno",
    title: "Photo sent by Nova, with Kestrel and Juno", qr: null,
    footage: { kind: "photo", url: FOOTAGE_PATH, muted: true, volume: 0 },
  }; // prettier-ignore
  const claim = { override_id: "tournament:footage", hidden: false, role: "hero", rank: 70, template: "tournament", content, steps: null, sound: null, on_end: "resume", starts_at: new Date().toISOString(), ends_at: null, expires_at: null, keep_ticker: true, keep_header: true }; // prettier-ignore
  return {
    ...s,
    regions: s.regions.map((r) => (r.id === "hero" ? { ...r, claim, widgets: [] } : r)),
  };
};
TOURNEY_HERO_VIEWS.push([SPOT_VIEW, "pulse"]);
TOURNEY_HERO_HANDS[SPOT_VIEW] = Object.assign(spot, { serve: serveFootage });
TOURNEY_HERO_DRAWN[SPOT_VIEW] = `${SCOPE} .lanstage-has-footage .lanstage-widget__footage-media`;
TOURNEY_HERO_CHECKS[SPOT_VIEW] = (page) => noCutText(page, SCOPE);
