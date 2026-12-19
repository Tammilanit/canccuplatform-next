/**
 * The zone's smoothness (#922; contracts/screen.md, Motion and burn-in drift): how long and soft
 * every transition is. It scales the durations the level and the theme give and sets their easing,
 * so it works with them, never against them: `quick` is the screens' old 1.2 s `ease`, the default
 * `smooth` and `very_smooth` are longer and ease in as well as out. The 400 ms opacity fade of the
 * level `none` and of reduced motion is never stretched: reduced motion still wins.
 */
import { FADE_MS } from "./display.js";
import type { Motion } from "./display.js";

export type Smoothness = "quick" | "smooth" | "very_smooth";

export const SMOOTHNESS: Readonly<Record<Smoothness, { factor: number; ease: string }>> = {
  quick: { factor: 1, ease: "ease" },
  smooth: { factor: 1.5, ease: "cubic-bezier(0.4, 0, 0.2, 1)" },
  very_smooth: { factor: 2.25, ease: "cubic-bezier(0.45, 0, 0.15, 1)" },
};

/** The state's smoothness; `smooth` when absent (a server before #922) or unknown. */
export function smoothnessOf(given: unknown): Smoothness {
  return typeof given === "string" && Object.hasOwn(SMOOTHNESS, given)
    ? (given as Smoothness)
    : "smooth";
}

/** How long a widget takes to fade in and out at `motion` and the zone's smoothness. */
export function fadeMs(motion: Motion, smoothness: unknown): number {
  if (motion === "none") return FADE_MS.none;
  return Math.round(FADE_MS[motion] * SMOOTHNESS[smoothnessOf(smoothness)].factor);
}

/** The factor and easing on the screen's root, for the CSS of every transition (screen.css). */
export function applySmoothness(root: HTMLElement, given: unknown): void {
  const smoothness = smoothnessOf(given);
  if (root.dataset.smoothness === smoothness) return;
  const { factor, ease } = SMOOTHNESS[smoothness];
  root.dataset.smoothness = smoothness;
  root.style.setProperty("--lanstage-smoothness", String(factor));
  root.style.setProperty("--lanstage-smooth-ease", ease);
}
