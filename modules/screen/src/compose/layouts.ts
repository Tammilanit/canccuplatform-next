/**
 * Which layout a zone draws and the role of each region (contracts/screen.md, Layouts and
 * regions). Layouts are theming data in the theme.schema.json `layout` shape; the built-ins are
 * used while the theme has none of that id.
 */
import { HEADER, HERO, RAIL, TICKER, VENUE_RAIL, at, landscape, w } from "./layout-parts.js";
import { handSetBoxes } from "./box-settings.js";
import { LIVING, SHAPES, isShape, livingBuiltIns } from "./layouts-living.js";
import { DEFAULT_TIMES } from "./times.js";

export interface Area {
  column: number;
  row: number;
  columns: number;
  rows: number;
}

/**
 * How wide `area` is on a screen drawing `layout`, in the look's unit, 1 % of the screen's short
 * side (player/src/screen.css, `--lanstage-u`), so the server sizes what its views put in a box
 * (the graphs' hour labels) as the player will draw it. Gaps are left out: they are small.
 */
export function unitsWide(area: Area, layout: Layout): number {
  const [w, h] = layout.aspect.split(":").map(Number) as [number, number];
  return (area.columns / layout.grid.columns) * ((100 * w) / Math.min(w, h));
}

export type Props = Record<string, string | number | boolean>;

export interface WidgetEntry {
  widget: string;
  /** `false`: switched off by the organiser, kept in its place and skipped (#787 D3). */
  enabled?: boolean;
  template?: string;
  embed?: string;
  props?: Props;
}

export interface LayoutRegion {
  id: string;
  area: Area;
  layer?: number;
  rotate_seconds?: number;
  widgets: WidgetEntry[];
  /** `false`: the box keeps its list and never picks from the zone's pool (#923 D5). */
  pool?: boolean;
}

export interface Layout {
  id: string;
  name: string;
  aspect: string;
  grid: { columns: number; rows: number };
  /** The theme's default for its header regions (theme.schema.json `layout.header`). */
  header?: "separate" | "shared";
  regions: LayoutRegion[];
}

// The six of contracts/screen.md, Built-in layouts, in the order Studio offers them. Dashboard's
// boxes are six different ones (sheet 10); its statistics show `empty` until the bot has counted
// something (a bound server, its feeds on), and wait meanwhile (waiting.ts).
// `hero`: the hero's turn, the event's `hero_turn_seconds` (times.ts; 45 s, #787 D4: 30–60 s, long
// enough to read a hero item across the hall). The venue rail turns with it, so with
// `hub_qr: rotate` its three items give the hub QR a turn every three hero turns (D14).
const builtIns = (hero: number): Layout[] => [
  landscape("pulse", "One big", [
    HEADER(),
    { id: "hero", area: at(1, 2, 8, 10), rotate_seconds: hero, widgets: HERO },
    { id: "rail", area: at(9, 2, 4, 6), rotate_seconds: 40, widgets: RAIL },
    { id: "venue_rail", area: at(9, 8, 4, 4), rotate_seconds: hero, widgets: VENUE_RAIL },
    TICKER(),
  ]),
  landscape("dashboard", "Six boxes", [
    HEADER(),
    { id: "hero", area: at(1, 2, 4, 5), rotate_seconds: hero, widgets: HERO },
    { id: "online", area: at(5, 2, 4, 5), rotate_seconds: 40, widgets: w("activity_graph") },
    { id: "voice", area: at(9, 2, 4, 5), rotate_seconds: 50, widgets: w("voice_rooms") },
    { id: "top_games", area: at(1, 7, 4, 5), rotate_seconds: 35, widgets: w("top_games") },
    { id: "right_now", area: at(5, 7, 4, 5), rotate_seconds: 55, widgets: w("stats") },
    { id: "rail", area: at(9, 7, 4, 5), rotate_seconds: 30, widgets: RAIL },
    TICKER(),
  ]),
  landscape("hero", "Hero", [
    HEADER(),
    { id: "hero", area: at(1, 2, 12, 10), rotate_seconds: hero, widgets: HERO },
    { id: "rail", area: at(1, 12, 12, 1), widgets: w("agenda_now") },
  ]),
  landscape("split", "Split", [
    HEADER(),
    { id: "hero", area: at(1, 2, 7, 10), rotate_seconds: hero, widgets: HERO },
    { id: "rail", area: at(8, 2, 5, 5), rotate_seconds: 40, widgets: RAIL },
    { id: "venue_rail", area: at(8, 7, 5, 5), rotate_seconds: hero, widgets: VENUE_RAIL },
    TICKER(),
  ]),
  // The quiet layout of large type for the night: its boxes keep their lists (#923 D5).
  // Its `online` box is one line, "N still online" (layouts.css), and waits for the bot's counts.
  // The big box takes turns between the clock and a live slideshow (#1613); with none, the
  // playlist is empty and skipped, so the clock stays alone.
  landscape("ambient", "Ambient", [
    { id: "header", area: at(1, 1, 12, 1), widgets: w("logo") },
    {
      id: "hero",
      area: at(2, 3, 10, 6),
      rotate_seconds: hero,
      widgets: w("clock", "playlist"),
      pool: false,
    },
    { id: "rail", area: at(2, 9, 10, 2), widgets: w("agenda_now"), pool: false },
    { id: "online", area: at(2, 11, 10, 1), widgets: w("stats"), pool: false },
  ]),
  {
    id: "pulse_portrait",
    name: "One big, on its side",
    aspect: "9:16",
    grid: { columns: 6, rows: 16 },
    // The Pulse's boxes stacked (sheet 10), with the Right now box between the rail and the venue rail.
    regions: [
      { id: "header", area: at(1, 1, 6, 2), widgets: w("logo", "clock") },
      { id: "hero", area: at(1, 3, 6, 6), rotate_seconds: hero, widgets: HERO },
      { id: "rail", area: at(1, 9, 6, 3), rotate_seconds: 40, widgets: RAIL },
      { id: "right_now", area: at(1, 12, 6, 2), rotate_seconds: 50, widgets: w("stats") },
      {
        id: "venue_rail",
        area: at(1, 14, 6, 2),
        rotate_seconds: hero,
        widgets: VENUE_RAIL,
      },
      { id: "ticker", area: at(1, 16, 6, 1), widgets: w("ticker") },
    ],
  },
  ...livingBuiltIns(hero),
];

export const BUILT_IN_LAYOUTS: readonly Layout[] = builtIns(DEFAULT_TIMES.hero_turn_seconds);

/** The built-ins with the event's `hero_turn_seconds`; absent or the default: BUILT_IN_LAYOUTS. */
export const builtInLayouts = (heroSeconds?: number): readonly Layout[] =>
  heroSeconds === undefined || heroSeconds === DEFAULT_TIMES.hero_turn_seconds
    ? BUILT_IN_LAYOUTS
    : builtIns(heroSeconds);

/**
 * One rule (plan L6): the schedule window's layout, then the zone's, each looked up in the theme
 * first (a theme layout with a built-in id replaces it) and then the built-ins; an id neither has
 * is skipped, and with none left the orientation's built-in, so a theme change or a stale window
 * never leaves a blank screen.
 */
export function chooseLayout(opts: {
  windowLayoutId: string | null;
  /** A scene's layout for the zone (D5); a schedule window's still wins, as planned content. */
  sceneLayoutId?: string | null;
  zoneLayoutId: string | null;
  themeLayouts: readonly Layout[];
  portrait: boolean;
  /** The event's `hero_turn_seconds`; absent: the default. */
  heroSeconds?: number | undefined;
  /** The shape a `living` id draws (living.ts); absent: One big, as `null` drew. */
  shapeId?: string | undefined;
  /** The zone's box settings for a layout id (box-settings.ts); absent: none. */
  settingsOf?: (id: string) => Record<string, Record<string, unknown>>;
}): Layout {
  const own = builtInLayouts(opts.heroSeconds);
  const orientation = opts.portrait ? "portrait" : "landscape";
  // `living` names the rule, not a grid: it draws its shape's layout, a theme's grid first.
  const shaped = (id: string | null): string | null =>
    id !== LIVING ? id : isShape(opts.shapeId) ? SHAPES[opts.shapeId][orientation] : null;
  // A held built-in shape draws its own 9:16 variant on a portrait screen, as a living one does,
  // unless a box of it is set by hand and the zone has no settings of its own for the variant:
  // those boxes stay until the crew lets go (U3 A). A zone saved without a layout stays `null`
  // (zones-living.ts) and turns by the fallback below, as it did before the living layout.
  const sideways = (id: string | null): string | null => {
    const shape = Object.values(SHAPES).find((s) => s.landscape === id);
    if (!opts.portrait || id === null || shape === undefined) return id;
    const set = opts.settingsOf ?? (() => ({}));
    const byHand = handSetBoxes(set(id)).length > 0 && Object.keys(set(shape.portrait)).length === 0; // prettier-ignore
    return opts.themeLayouts.some((l) => l.id === id) || byHand ? id : shape.portrait;
  };
  const find = (given: string | null): Layout | undefined => {
    const id = sideways(shaped(given));
    return id === null
      ? undefined
      : (opts.themeLayouts.find((l) => l.id === id) ?? own.find((l) => l.id === id));
  };
  const fallback = opts.portrait ? "pulse_portrait" : "pulse";
  return (
    find(opts.windowLayoutId) ??
    find(opts.sceneLayoutId ?? null) ??
    find(opts.zoneLayoutId) ??
    (find(fallback) as Layout)
  );
}

export const ROLES = [
  "full",
  "hero",
  "rail",
  "venue_rail",
  "ticker",
  "header",
  "backdrop",
  "overlay",
] as const;
export type Role = (typeof ROLES)[number];

const ALIASES: Record<string, Role> = { main: "hero", side: "rail" };
// Only the synthetic regions hold these two, so a theme can never make a region a takeover target.
const SYNTHETIC_ONLY = new Set<string>(["full", "overlay"]);

function asRole(value: unknown): Role | null {
  return typeof value === "string" && (ROLES as readonly string[]).includes(value)
    ? (value as Role)
    : null;
}

/** The zone's setting, then the id itself, then the aliases; `full` and `overlay` never. */
export function roleOf(regionId: string, zoneSetting: unknown): Role | null {
  const role = asRole(zoneSetting) ?? asRole(regionId) ?? ALIASES[regionId] ?? null;
  return role === null || SYNTHETIC_ONLY.has(role) ? null : role;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;

/**
 * Theme layouts as theming serves them. Theming validates them against theme.schema.json, but a
 * region without `area` or `widgets` would fail every screen of the zone, so it is dropped here.
 */
export function themeLayouts(value: unknown): Layout[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((l: unknown): Layout[] => {
    if (
      !isObject(l) ||
      typeof l.id !== "string" ||
      !isObject(l.grid) ||
      !Array.isArray(l.regions)
    ) {
      return [];
    }
    const regions = (l.regions as unknown[]).filter(
      (r): r is LayoutRegion =>
        isObject(r) && typeof r.id === "string" && isObject(r.area) && Array.isArray(r.widgets),
    );
    // A theme can replace a shape's grid, never hide the rule that picks the shape (#1496).
    if (regions.length === 0 || l.id === LIVING) return [];
    const { header, ...rest } = l as unknown as Layout;
    // An unknown `header` would split or merge by accident; without it the screen's default holds.
    const known = header === "separate" || header === "shared";
    return [{ ...rest, ...(known ? { header } : {}), regions }];
  });
}
