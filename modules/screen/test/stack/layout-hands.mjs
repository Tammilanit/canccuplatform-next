// The handed layout shots beyond the pool's (screens.mjs, layoutShot): the lead's plan-vs-build
// frames and the header's at 2K (pvb-shots.mjs), the tournament's window at the hero's size
// (handed-tourney-hero.mjs) and the Hero layout's hero on its run of show (hero-run-of-show.mjs).
import { HEADER_HANDS, PVB_HANDS } from "./pvb-shots.mjs";
import { TOURNEY_HERO_HANDS } from "./handed-tourney-hero.mjs";
import { VIEW as RUN_OF_SHOW_VIEW, withRunOfShow } from "./hero-run-of-show.mjs";

export const LAYOUT_HANDS = {
  ...PVB_HANDS,
  ...HEADER_HANDS,
  ...TOURNEY_HERO_HANDS,
  [RUN_OF_SHOW_VIEW]: withRunOfShow,
};
