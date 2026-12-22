/**
 * Box settings per layout (contracts/screen.md, Box settings per layout; #923 D1, D2): `regions`
 * are the zone's own layout's, `regions_by_layout` every other layout's. The layout a screen draws,
 * whichever chose it (the zone, a schedule window, a scene, a portrait screen), takes its own
 * settings and nothing from another layout's, so a box set for one grid never lands on another.
 */
import type { Layout } from "./layouts.js";

export type Settings = Record<string, Record<string, unknown>>;

export interface PerLayout {
  layoutId: string | null;
  regions: Settings;
  regionsByLayout?: Record<string, Settings>;
}

/** `null` counts as `pulse`, as the zone's own layout always has. */
export const ownLayoutId = (layoutId: string | null): string => layoutId ?? "pulse";

export function boxSettingsFor(zone: PerLayout, layout: Pick<Layout, "id">): Settings {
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
