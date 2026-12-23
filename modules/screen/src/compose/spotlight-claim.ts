/**
 * The crew spotlight's Screen choices (#1496, U9 A; contracts/screen.md, The crew spotlight's
 * Screen choices): Moments sends a `top_games` or `today_numbers` claim with no content of its
 * own, and Screen fills it from its own reads at each compose, so it is live as long as it runs.
 */
import type { Override } from "./claims.js";
import { viewOf } from "./widgets.js";
import type { ZoneFacts } from "./widgets.js";

const FILLED = new Set(["top_games", "today_numbers"]);

/**
 * The claim with the widget's view over its content; the claim's own marks (`from_crew`, `qr`)
 * stay. Today in numbers plays at wind-down only in a rotation; a crew's ask is for now.
 */
export function spotlightClaim(o: Override, facts: ZoneFacts): Override {
  if (!FILLED.has(o.template)) return o;
  const view = viewOf(o.template, {}, o.template === "today_numbers" ? { ...facts, phase: "wind_down" } : facts); // prettier-ignore
  if (view.empty) return o;
  const own = Object.fromEntries(Object.entries(view).filter(([k]) => !["qr", "stale", "empty"].includes(k))); // prettier-ignore
  return { ...o, content: { ...o.content, ...own } };
}

/** Whether a placed claim draws `type`: its sources are then read, at any day phase. */
export function claimShows(
  views: readonly { regions: readonly { claim: { template: string } | null }[] }[],
  type: string,
): boolean {
  return views.some((v) => v.regions.some((r) => r.claim?.template === type));
}

/**
 * Whether Today in numbers' sources are read: at wind-down, when its box plays, or while a placed
 * claim draws it. Otherwise its counts would move every zone's version at each count for nothing.
 */
export function todayRead(
  phase: string | undefined,
  views: readonly { regions: readonly { claim: { template: string } | null }[] }[],
): boolean {
  return phase === "wind_down" || claimShows(views, "today_numbers");
}
