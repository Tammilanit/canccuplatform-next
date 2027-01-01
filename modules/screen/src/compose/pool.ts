/**
 * The zone's pool (contracts/screen.md, The pool; #923 D4, D5, D8): every catalogue widget that
 * plays by itself, its kind (no two of a kind back to back in a box) and the smallest box it suits
 * at 1920 × 1080 (a portrait box at 1080 × 1920). The sizes follow the catalogue's type sizes at
 * 20 m (docs/design/widgets.md): below them a widget's rows or digits would not fit its box.
 */
import type { Area, Layout, LayoutRegion, Role } from "./layouts.js";

export type Kind = "schedule" | "food" | "tournament" | "games" | "people" | "media";

export interface PoolWidget {
  widget: string;
  kind: Kind;
  /** The smallest box, in pixels at 1080p. */
  min: { width: number; height: number };
  props?: Record<string, string | number | boolean>;
}

const at = (width: number, height: number) => ({ width, height });

/** In the catalogue's order, which also breaks ties in a box's order. */
export const POOL: readonly PoolWidget[] = [
  { widget: "countdown", kind: "schedule", min: at(640, 360) },
  { widget: "countdown", kind: "schedule", min: at(640, 360), props: { highlight: true } },
  { widget: "agenda_timeline", kind: "schedule", min: at(640, 360) },
  { widget: "agenda_now", kind: "schedule", min: at(480, 240) },
  { widget: "food_status", kind: "food", min: at(480, 240) },
  { widget: "leaderboard", kind: "tournament", min: at(480, 360) },
  { widget: "bracket", kind: "tournament", min: at(960, 540) },
  { widget: "tournament_progress", kind: "tournament", min: at(480, 240) },
  { widget: "finalist_cards", kind: "tournament", min: at(960, 540) },
  // The evening's stories (#950): from a rail up; the hype curve keeps them out of the hero until
  // their session is live (pool-weights.ts).
  { widget: "player_spotlight", kind: "tournament", min: at(640, 450) },
  { widget: "stat_highlight", kind: "tournament", min: at(640, 360) },
  { widget: "rivalry", kind: "tournament", min: at(640, 360) },
  { widget: "climber", kind: "tournament", min: at(640, 360) },
  { widget: "session_recap", kind: "tournament", min: at(640, 450) },
  { widget: "best_moments", kind: "tournament", min: at(640, 450) },
  { widget: "now_playing", kind: "games", min: at(480, 360) },
  { widget: "top_games", kind: "games", min: at(480, 360) },
  { widget: "hot_game", kind: "games", min: at(640, 450) },
  // The mini tourney (#1730): one box, or two wide or high; played while a season is there.
  { widget: "finals", kind: "tournament", min: at(640, 450) },
  { widget: "stats", kind: "people", min: at(480, 180) },
  // The event's life as several graphs that take turns (#987, sheet 16); each waits under 3 hours.
  { widget: "activity_graph", kind: "people", min: at(640, 360) },
  { widget: "activity_graph", kind: "people", min: at(640, 360), props: { metric: "in_voice" } },
  { widget: "activity_graph", kind: "people", min: at(640, 360), props: { metric: "messages" } },
  { widget: "activity_graph", kind: "people", min: at(640, 360), props: { window: "event", type: "area" } }, // prettier-ignore
  { widget: "activity_graph", kind: "people", min: at(640, 360), props: { metric: "games", window: "event", type: "hour_by_day" } }, // prettier-ignore
  { widget: "voice_rooms", kind: "people", min: at(480, 240) },
  { widget: "today_numbers", kind: "people", min: at(640, 450) },
  { widget: "photo", kind: "media", min: at(640, 450) },
  // A 16:9 slide across a portrait screen: One big and Quiet play the slideshow both ways up (#1496).
  { widget: "playlist", kind: "media", min: at(1080, 608) },
];

/** The widget types a zone's `pool.exclude` may name. */
export const POOL_TYPES: readonly string[] = [...new Set(POOL.map((p) => p.widget))];

/** A pool entry's identity: its type, `countdown:highlight` for tonight's highlight. */
export const poolKey = (widget: string, props?: Record<string, unknown>): string =>
  widget === "countdown" && props?.highlight === true ? "countdown:highlight" : widget;

export const kindOf = (widget: string): Kind | null =>
  POOL.find((p) => p.widget === widget)?.kind ?? null;

/** A box's size in pixels at 1080p, from its area on the layout's grid. */
export function boxPixels(area: Area, layout: Layout): { width: number; height: number } {
  const portrait = layout.aspect === "9:16";
  const [w, h] = portrait ? [1080, 1920] : [1920, 1080];
  return {
    width: (area.columns * w) / layout.grid.columns,
    height: (area.rows * h) / layout.grid.rows,
  };
}

export const fits = (p: PoolWidget, box: { width: number; height: number }): boolean =>
  box.width >= p.min.width && box.height >= p.min.height;

/**
 * The layout-list entries a pool box keeps (#919): they play only when they have something and
 * jump the queue then (director.ts ANY_ROTATION), so the pool never replaces them.
 */
export const JUMP_ONLY: ReadonlySet<string> = new Set(["milestone", "photo_pop"]);

/** Roles whose boxes keep their own lists and turns (D5): the venue rail's hub QR cadence too. */
const OWN_LIST_ROLES: ReadonlySet<Role> = new Set(["header", "ticker", "venue_rail", "backdrop"]);

/**
 * Whether a box picks from the pool: no own list (`widgets`), a role that does not keep its list,
 * and a layout that does not mark it `pool: false` (Ambient's large type, a theme's embed).
 */
export function poolBox(
  source: LayoutRegion,
  role: Role | null,
  setting: Record<string, unknown>,
): boolean {
  if (Array.isArray(setting.widgets)) return false;
  if (role !== null && OWN_LIST_ROLES.has(role)) return false;
  return source.pool !== false;
}
