/**
 * Box settings per layout (contracts/screen.md, Box settings per layout; #923 D1, D2): `regions`
 * are the zone's own layout's, `regions_by_layout` every other layout's. The layout a screen draws,
 * whichever chose it (the zone, a schedule window, a scene, a portrait screen), takes its own
 * settings and nothing from another layout's, so a box set for one grid never lands on another.
 */
import type { Layout } from "./layouts.js";
import { LIVING, SHAPES } from "./layouts-living.js";

export type Settings = Record<string, Record<string, unknown>>;

export interface PerLayout {
  layoutId: string | null;
  regions: Settings;
  regionsByLayout?: Record<string, Settings>;
}

/** The layout id a zone plays by: a schedule window's, a scene's, else its own (chooseLayout's order). */
export const playsBy = (window: string | null, scene: string | null, zone: string | null) =>
  window ?? scene ?? zone;

/** `null` counts as `pulse`, as the zone's own layout always has. */
export const ownLayoutId = (layoutId: string | null): string => layoutId ?? "pulse";

/** The layouts the living rule draws: the four shapes, both ways up. */
const SHAPE_LAYOUTS: ReadonlySet<string> = new Set(Object.values(SHAPES).flatMap((s) => [s.landscape, s.portrait])); // prettier-ignore

/**
 * `by` is the layout id the zone plays by (shape.ts, playsBy): a schedule window's, a scene's, else
 * its own. A living zone's own settings hold in whichever shape the living rule draws (the shapes
 * share box ids, so a box keeps its settings when the shape changes); a window's or a scene's
 * layout holds the zone for its time and plays its own `regions_by_layout` entry, as any hold does.
 */
export function boxSettingsFor(
  zone: PerLayout,
  layout: Pick<Layout, "id">,
  by: string | null,
): Settings {
  if (by === LIVING && SHAPE_LAYOUTS.has(layout.id)) return zone.regions;
  if (layout.id === ownLayoutId(zone.layoutId)) return zone.regions;
  return zone.regionsByLayout?.[layout.id] ?? {};
}

/** What sets a box by hand: such a box is a hold (U3 A, #1496), never a living zone's setting. */
const HAND_SET = ["widgets", "pin", "area", "hidden"] as const;

/** The ids of the boxes `regions` set by hand. */
export const handSetBoxes = (regions: Settings | null | undefined): string[] =>
  Object.entries(regions ?? {})
    .filter(([, s]) => HAND_SET.some((k) => s[k] !== undefined && s[k] !== null))
    .map(([id]) => id);
