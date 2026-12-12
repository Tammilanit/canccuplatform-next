// The handed layout shots beyond the pool's (screens.mjs, layoutShot): the lead's plan-vs-build
// frames (pvb-shots.mjs) and the tournament's window at the hero's size (handed-tourney-hero.mjs).
import { PVB_HANDS } from "./pvb-shots.mjs";
import { TOURNEY_HERO_HANDS } from "./handed-tourney-hero.mjs";

export const LAYOUT_HANDS = { ...PVB_HANDS, ...TOURNEY_HERO_HANDS };
