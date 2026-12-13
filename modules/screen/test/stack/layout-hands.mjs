// The handed layout shots beyond the pool's (screens.mjs, layoutShot): the lead's plan-vs-build
// frames and the header's at 2K (pvb-shots.mjs) and the tournament's window at the hero's size (handed-tourney-hero.mjs).
import { HEADER_HANDS, PVB_HANDS } from "./pvb-shots.mjs";
import { TOURNEY_HERO_HANDS } from "./handed-tourney-hero.mjs";

export const LAYOUT_HANDS = { ...PVB_HANDS, ...HEADER_HANDS, ...TOURNEY_HERO_HANDS };
