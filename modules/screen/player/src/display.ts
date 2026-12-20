/**
 * How the screen's regions and ticker move and drift (contracts/screen.md, Motion and burn-in
 * drift); the level they follow is motion.ts's.
 */
import type { LegacyMotion } from "@lanstage/ui";

export type Motion = LegacyMotion;

/**
 * How long a widget takes to fade in and out. Never a cut (#787 D5): a turn is a crossfade with
 * the motion pack's move at `calm` and above, and an opacity crossfade alone at `none` and under
 * reduced motion, since a fade is not motion in that sense and a cut is what made the screen dull.
 */
export const FADE_MS: Readonly<Record<Motion, number>> = { moderate: 1200, calm: 1200, none: 400 };

/**
 * The drift's direction at minute `m` of the server's hour, a unit vector the CSS scales by a
 * quarter of the theme's `safe_inset`: one step a minute, a full circle in an hour.
 */
export function driftAt(serverMs: number): { x: number; y: number } {
  const minute = Math.floor(serverMs / 60_000) % 60;
  const angle = (2 * Math.PI * minute) / 60;
  return { x: Math.cos(angle), y: Math.sin(angle) };
}

/**
 * The screen's size over 1080p (#900 A): the layout's short side (letterboxed to its aspect
 * `ratio`, width over height) over 1080 px. The theme's `gap` and `safe_inset` are lengths at
 * 1080p; screen.css multiplies them by this, so every gutter scales with the screen as the type
 * does (`--lanstage-u`), and at 2K and 4K the boxes stand as far apart as on a 1080p kiosk.
 */
export function screenScale(width: number, height: number, ratio: number): number {
  const w = Math.min(width, height * ratio);
  const h = Math.min(height, width / ratio);
  const short = Math.min(w, h);
  return short > 0 ? short / 1080 : 1;
}
