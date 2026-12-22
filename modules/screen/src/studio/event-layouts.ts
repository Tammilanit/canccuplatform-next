/** The layouts an event offers: the zone editor's and the window editor's choices. */
import { BUILT_IN_LAYOUTS, builtInLayouts, themeLayouts } from "../compose/layouts.js";
import type { Layout } from "../compose/layouts.js";
import type { Sources } from "../compose/sources.js";
import { DEFAULT_TIMES, timesOf, type Times } from "../compose/times.js";
import type { Settings } from "../health.js";

/**
 * The built-in layouts, each replaced by a theme layout of the same id, then the theme's own;
 * the built-ins' hero turns for `heroSeconds`, the event's `hero_turn_seconds` (default: 45 s).
 */
export async function layoutsOf(
  sources: Sources,
  tenantId: string,
  heroSeconds?: number,
): Promise<Layout[]> {
  const theme = await sources.theme(tenantId).catch(() => null);
  const own = themeLayouts(theme?.layouts);
  return [
    ...builtInLayouts(heroSeconds).map((b) => own.find((l) => l.id === b.id) ?? b),
    ...own.filter((l) => !BUILT_IN_LAYOUTS.some((b) => b.id === l.id)),
  ];
}

/**
 * The event's times as its screens play them (#1491; src/compose/display.ts reads the same), so
 * Studio names their turns; while admin's settings cannot be read, the defaults, as the page
 * draws without them.
 */
export async function eventTimes(settings: Settings): Promise<Readonly<Times>> {
  try {
    await settings.ensure();
    return timesOf((key, fallback) => settings.get(key, fallback));
  } catch {
    return DEFAULT_TIMES;
  }
}
