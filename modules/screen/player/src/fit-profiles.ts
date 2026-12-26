/**
 * Which steps of the fit cascade each list widget may take (#1088, fit-cascade.ts), keyed by its
 * stable class, so a theme's own template of the widget fits the same way. Steps are the type
 * scale's (#1030): title 5.5, band 4.4, row 4, the floor meta 3.4; a list grows at most to title
 * (#1030 D4). Avatars and second lines drop under the band step (44 px at 1920).
 */
import type { Profile } from "./fit-cascade.js";

const GROWING = [5.5, 4.4, 4, 3.4] as const;

/** A list that may take columns and pages: voice rooms, a leaderboard, a bracket's matches. */
const PAGED: Profile = { steps: GROWING, base: 4, leanBelow: 4.4, columns: true, pages: true };

/**
 * The lobby's panel of nicks: it grows in balanced columns before it scales down (#1098), in
 * finer steps above the band's, so a short list fills its box (r2-03a: twelve names, r2-01a:
 * eighteen) rather than stop a step short with its lower third empty.
 */
const PANEL: Profile = { ...PAGED, steps: [7, 6.4, 5.8, 5.2, 4.8, 4.4, 4, 3.4], growColumns: true };

export const PROFILES: Readonly<Record<string, Profile>> = {
  voice_rooms: PAGED,
  leaderboard: PAGED,
  // A bracket's every match, two names each: a box of four or more runs out of a Dashboard box
  // without columns and pages (player-finnish-fit.browser.test.ts).
  bracket: PAGED,
};

/**
 * A panel of names inside a widget the engine fits as a box of its own: the tournament lobby's
 * "Still missing" (the lead's frame r2-01-rules-b draws that very list at five sizes).
 */
export const PANELS = ".lanstage-widget__tourney--lobby .lanstage-widget__tourney-panel";

/** The boxes the engine fits: a widget of a profiled type, outside the header and the ticker. */
export const FITTED = [
  ...Object.keys(PROFILES).map(
    (type) =>
      `.lanstage-region:not([data-role="header"], [data-role="ticker"]) > .lanstage-widget--${type}`,
  ),
  PANELS,
].join(", ");

/** The widget type of a fitted box, from its stable class. */
export function profileOf(box: Element): Profile | undefined {
  if (box.matches(PANELS)) return PANEL;
  for (const [type, profile] of Object.entries(PROFILES))
    if (box.classList.contains(`lanstage-widget--${type}`)) return profile;
  return undefined;
}
