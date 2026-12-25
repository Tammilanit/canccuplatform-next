/**
 * The parts the built-in layouts share (layouts.ts, layouts-living.ts): the grid helpers, the
 * header and the ticker, and the boxes' own picks, so a box keeps its picks in every shape.
 */
import type { Area, Layout, LayoutRegion, WidgetEntry } from "./layouts.js";

export const at = (column: number, row: number, columns: number, rows: number): Area => ({
  column,
  row,
  columns,
  rows,
});
export const w = (...types: string[]): WidgetEntry[] => types.map((widget) => ({ widget }));

/** The hub QR's mark: a `qr` entry with this path is the hub's code (parts.ts). */
export const HUB_QR_PATH = "/notify/";
/**
 * What the hub QR opens and says (#1557, D5 A, L11 B): Now at the screen's own place, as
 * "What's on now", whatever an older zone stored as its label. `hub` marks it for the player
 * (isHubQr in player/src/turns.ts), which no longer can tell it by its url.
 */
export const hubTarget = (origin: string, zoneKey: string | undefined) => ({
  url: `${origin}/${zoneKey ? `?zone=${encodeURIComponent(zoneKey)}` : ""}`,
  label: "What's on now",
  hub: true,
});

// The hub QR is a widget of its own, so it stays on the venue rail when the venue has nothing to
// show or its read fails (one hub QR per screen, plan U4); `checkin_qr` is left to the zones that
// want it, because check-in is never mandatory (0027) and a built-in would put it on every screen.
export const VENUE_RAIL: WidgetEntry[] = [
  { widget: "qr", props: { url: HUB_QR_PATH, label: "What's on now" } },
  { widget: "venue_info" },
  { widget: "food_status" },
];
// The idle rotation (#787 D1): the PO's items in the PO's order. One whose source has nothing is
// skipped (`skip_empty`), so a screen plays only what the event has. Tonight's highlight, the
// surge, the bracket and "Today in numbers" stay for the zones that list them. The coming hours
// are the run of show's Hours page (#1088), so the hero no longer shows them a second time; Right
// now (`stats`) is never a hero turn (region.ts, NOT_HERO, #1105).
export const HERO: WidgetEntry[] = w(
  "countdown",
  "food_status",
  "leaderboard",
  "now_playing",
  "photo",
  "playlist",
);
// A milestone's card holds the rail for its 5 minutes when one is reached (#919), else is skipped.
export const RAIL = w("agenda_now", "countdown", "milestone");

export const HEADER = (): LayoutRegion => ({
  id: "header",
  area: at(1, 1, 12, 1),
  widgets: w("logo", "clock"),
});
export const TICKER = (): LayoutRegion => ({
  id: "ticker",
  area: at(1, 12, 12, 1),
  layer: 1,
  widgets: w("ticker"),
});
export const landscape = (id: string, name: string, regions: LayoutRegion[]): Layout => ({
  id,
  name,
  aspect: "16:9",
  grid: { columns: 12, rows: 12 },
  regions,
});
