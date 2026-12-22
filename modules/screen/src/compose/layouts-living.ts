/**
 * The living layout's shapes (#1496; contracts/screen.md, The living layout): One big (`pulse`),
 * Busy, Six boxes (`dashboard`) and Quiet, each a built-in layout with a 9:16 variant. The 16:9
 * shapes reuse the boxes' ids, so a box keeps its id, its turn and its settings when the shape
 * changes. `living` names the rule that picks the shape (living.ts), never a grid of its own.
 */
import { HEADER, HERO, RAIL, TICKER, at, landscape, w } from "./layout-parts.js";
import type { Layout, LayoutRegion } from "./layouts.js";

export const LIVING = "living";

export type Shape = "big" | "busy" | "six" | "quiet";

/** Each shape's layout id per orientation. */
export const SHAPES: Readonly<Record<Shape, { landscape: string; portrait: string }>> = {
  big: { landscape: "pulse", portrait: "pulse_portrait" },
  busy: { landscape: "busy", portrait: "busy_portrait" },
  six: { landscape: "dashboard", portrait: "dashboard_portrait" },
  quiet: { landscape: "quiet", portrait: "quiet_portrait" },
};

export const isShape = (v: unknown): v is Shape => typeof v === "string" && v in SHAPES;

const portrait = (id: string, name: string, regions: LayoutRegion[]): Layout => ({
  id,
  name,
  aspect: "9:16",
  grid: { columns: 6, rows: 16 },
  regions: [
    { id: "header", area: at(1, 1, 6, 2), widgets: w("logo", "clock") },
    ...regions,
    { id: "ticker", area: at(1, 16, 6, 1), widgets: w("ticker") },
  ],
});

/**
 * The shapes the living layout adds to Pulse, Dashboard and Portrait (layouts.ts). Each box's
 * turn is that of the box with the same id there; `hero` the event's `hero_turn_seconds`.
 */
export const livingBuiltIns = (hero: number): Layout[] => [
  landscape("busy", "Busy", [
    HEADER(),
    { id: "hero", area: at(1, 2, 8, 6), rotate_seconds: hero, widgets: HERO },
    { id: "rail", area: at(9, 2, 4, 6), rotate_seconds: 40, widgets: RAIL },
    { id: "online", area: at(1, 8, 4, 4), rotate_seconds: 40, widgets: w("activity_graph") },
    { id: "voice", area: at(5, 8, 4, 4), rotate_seconds: 50, widgets: w("voice_rooms") },
    { id: "top_games", area: at(9, 8, 4, 4), rotate_seconds: 35, widgets: w("top_games") },
    TICKER(),
  ]),
  landscape("quiet", "Quiet", [
    HEADER(),
    { id: "hero", area: at(1, 2, 7, 10), rotate_seconds: hero, widgets: HERO },
    { id: "right_now", area: at(8, 2, 5, 5), rotate_seconds: 55, widgets: w("stats") },
    { id: "rail", area: at(8, 7, 5, 5), rotate_seconds: 40, widgets: RAIL },
    TICKER(),
  ]),
  portrait("busy_portrait", "Busy, on its side", [
    { id: "hero", area: at(1, 3, 6, 5), rotate_seconds: hero, widgets: HERO },
    { id: "rail", area: at(1, 8, 6, 3), rotate_seconds: 40, widgets: RAIL },
    { id: "voice", area: at(1, 11, 6, 3), rotate_seconds: 50, widgets: w("voice_rooms") },
    { id: "right_now", area: at(1, 14, 6, 2), rotate_seconds: 50, widgets: w("stats") },
  ]),
  portrait("dashboard_portrait", "Six boxes, on its side", [
    { id: "hero", area: at(1, 3, 6, 4), rotate_seconds: hero, widgets: HERO },
    { id: "online", area: at(1, 7, 3, 3), rotate_seconds: 40, widgets: w("activity_graph") },
    { id: "voice", area: at(4, 7, 3, 3), rotate_seconds: 50, widgets: w("voice_rooms") },
    { id: "top_games", area: at(1, 10, 3, 3), rotate_seconds: 35, widgets: w("top_games") },
    { id: "right_now", area: at(4, 10, 3, 3), rotate_seconds: 55, widgets: w("stats") },
    { id: "rail", area: at(1, 13, 6, 3), rotate_seconds: 30, widgets: RAIL },
  ]),
  portrait("quiet_portrait", "Quiet, on its side", [
    { id: "hero", area: at(1, 3, 6, 7), rotate_seconds: hero, widgets: HERO },
    { id: "right_now", area: at(1, 10, 6, 3), rotate_seconds: 50, widgets: w("stats") },
    { id: "rail", area: at(1, 13, 6, 3), rotate_seconds: 40, widgets: RAIL },
  ]),
];
