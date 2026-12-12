// The tournament's window at the hero's size (#1089): each window phase in the layout's own hero
// box, on the Pulse and on the Dashboard (its hero grown to 8 × 10 with two boxes beside it, as
// pool-shots.mjs hands the four-box Dashboard), as the takeover rule places the story once its hot
// minute is over or while an announcement or a food update sits beside it (src/compose/tourney.ts,
// zone-claims.ts). The same fit check as on the whole stage: no line cut, nothing past the box.
import { noCutText, WINDOW_KINDS, withTourney } from "./handed-tourney.mjs";
import { POOL_BOXES, withBoxes } from "./pool-shots.mjs";

const LAYOUTS = ["pulse", "dashboard"];
const look = (kind) => kind.replace("_", "-");
const viewOf = (kind, layout) => `${layout}-tourney-hero-${look(kind)}`;
/** The box that holds the story: the hero, whatever the layout calls it. */
const SCOPE = ".canccu-region:has(> .canccu-widget--tournament)";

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
  ALL.map(([kind, layout]) => [viewOf(kind, layout), `${SCOPE} .canccu-widget__tourney--${look(kind)}`]), // prettier-ignore
);

export const TOURNEY_HERO_CHECKS = Object.fromEntries(
  ALL.map(([kind, layout]) => [viewOf(kind, layout), (page) => noCutText(page, SCOPE)]),
);
