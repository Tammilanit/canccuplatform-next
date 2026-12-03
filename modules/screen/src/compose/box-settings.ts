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

export function boxSettingsFor(zone: PerLayout, layout: Layout): Settings {
  if (layout.id === ownLayoutId(zone.layoutId)) return zone.regions;
  return zone.regionsByLayout?.[layout.id] ?? {};
}
