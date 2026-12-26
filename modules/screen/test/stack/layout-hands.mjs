// The handed layout shots beyond the pool's (screens.mjs, layoutShot): the lead's plan-vs-build
// frames and the header's at 2K (pvb-shots.mjs), the tournament's window at the hero's size
// (handed-tourney-hero.mjs), the Hero layout's hero on its run of show, also with one item left
// (hero-run-of-show.mjs), and Ambient on a slide's turn (ambient-slide.mjs).
import { HEADER_HANDS, PVB_HANDS } from "./pvb-shots.mjs";
import { TOURNEY_HERO_HANDS } from "./handed-tourney-hero.mjs";
import { LONE_VIEWS, VIEW as RUN_OF_SHOW_VIEW, withLoneRunOfShow, withRunOfShow } from "./hero-run-of-show.mjs"; // prettier-ignore
import { VIEW as AMBIENT_SLIDE, withAmbientSlide } from "./ambient-slide.mjs";
import { withShapeStats } from "./handed.mjs";

export const LAYOUT_HANDS = {
  ...PVB_HANDS,
  ...HEADER_HANDS,
  ...TOURNEY_HERO_HANDS,
  [RUN_OF_SHOW_VIEW]: withRunOfShow,
  ...Object.fromEntries(Object.entries(LONE_VIEWS).map(([view, name]) => [view, withLoneRunOfShow(name)])), // prettier-ignore
  [AMBIENT_SLIDE]: withAmbientSlide,
  // The living layout's shapes held (#1496), with their statistics as the bot would send them.
  busy: withShapeStats,
  quiet: withShapeStats,
};
