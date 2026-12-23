/**
 * What the zone editor says about the zone as it plays (#923 sheet 01): which schedule windows and
 * which scene switch it to another layout, for the summary line and the layout tabs, and what each
 * pool widget is doing now, for the pool's rows. Read with the page; a failed read leaves the
 * rows saying only what the zone's own settings say, never an error page.
 */
import type { TenantContext } from "@lanstage/kit";
import { shownAt } from "../compose/build.js";
import { NEWS_MS } from "../compose/news.js";
import type { RegionView } from "../compose/region.js";
import { loadScene } from "../compose/scenes.js";
import { composeZone } from "../compose/state.js";
import type { ComposeDeps } from "../compose/state.js";
import { loadWindows } from "../tick/content.js";
import { readTourney } from "../compose/tourney.js";
import type { TourneyChoice } from "./tourney-settings.js";
import { shapeOf } from "./shape-words.js";
import type { ShapeView } from "./shape-words.js";

/** A schedule window or the zone's scene that draws another layout than the zone's own. */
export interface LayoutSwitch {
  layout: string;
  kind: "window" | "scene";
  /** The window's times ("20:00–22:00"), empty for a run-of-show window; the scene's name. */
  text: string;
}

export type PoolNow =
  | { kind: "showing"; box: string; layout: string }
  | { kind: "news"; minutes: number }
  | { kind: "empty" };

export interface EditorLive {
  switches: LayoutSwitch[];
  /** By widget type (`countdown`'s highlight counts as `countdown`). */
  now: Record<string, PoolNow>;
  /** The event's tournaments, for a tournament box's tie to one (tourney-settings.ts, #1495). */
  tournaments?: TourneyChoice[];
  /** The shape playing now and why (`display.shape`); null before a compose answered. */
  shape: ShapeView | null;
}

export const NO_LIVE: EditorLive = { switches: [], now: {}, shape: null };

const clock = (m: number): string =>
  `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

/**
 * Each pool widget's state in the regions the zone's screens draw now: showing in a box, news a
 * box will give the next turn (news.ts), or nothing to show; showing in one box wins over news,
 * and news over empty, in another. Tonight's highlight is a `countdown` too. `label` names a box as Studio does.
 */
export function poolNow(
  regions: readonly Pick<RegionView, "id" | "rotation" | "order" | "widgets">[],
  layoutName: string,
  zoneKey: string,
  nowMs: number,
  label: (id: string) => string,
  /** The event's `news_seconds` as the zone's state carries it. */
  newsMs = NEWS_MS,
): Record<string, PoolNow> {
  const now: Record<string, PoolNow> = {};
  const rank = { showing: 3, news: 2, empty: 1 } as const;
  const put = (type: string, state: PoolNow) => {
    const was = now[type];
    if (was === undefined || rank[state.kind] > rank[was.kind]) now[type] = state;
  };
  // Underscored ids are the header's and the hub QR's parts (parts.ts), never a pool box.
  for (const r of regions.filter((x) => !x.id.startsWith("_"))) {
    for (const w of r.widgets) {
      const type = w.widget;
      const newsAt = w.news_at === undefined ? NaN : Date.parse(w.news_at);
      if (nowMs - newsAt < newsMs)
        put(type, { kind: "news", minutes: Math.floor((nowMs - newsAt) / 60_000) });
      else if (w.view.empty) put(type, { kind: "empty" });
    }
    const shown = shownAt(r, zoneKey, nowMs);
    if (shown !== null)
      put(shown.widget, { kind: "showing", box: label(r.id), layout: layoutName });
  }
  return now;
}

const newsMsOf = (c: { display?: { times?: { news_seconds: number } } } | null): number =>
  (c?.display?.times?.news_seconds ?? NEWS_MS / 1000) * 1000;

export async function readEditorLive(
  deps: ComposeDeps,
  ctx: TenantContext,
  host: string,
  zone: { key: string; layout_id: string | null },
  label: (id: string) => string,
): Promise<EditorLive> {
  const own = zone.layout_id ?? "pulse";
  const nowMs = (deps.now ?? Date.now)();
  const [windows, scene] = await deps.db.tenant(
    async (c) => [await loadWindows(c, zone.key), (await loadScene(c, zone.key)).scene] as const,
  );
  const switches: LayoutSwitch[] = windows.flatMap((w): LayoutSwitch[] => {
    if (w.layoutId === null || w.layoutId === own) return [];
    const text = "days" in w ? `${clock(w.startMinute)}–${clock(w.endMinute)}` : "";
    return [{ layout: w.layoutId, kind: "window", text }];
  });
  if (scene?.layout != null && scene.layout !== own)
    switches.push({ layout: scene.layout, kind: "scene", text: scene.name });
  // What plays now comes from the zone's composition, as a screen of the zone would draw it, as a
  // preview at the real time: it writes nothing, the shape row least of all, which only the live
  // compose writes (contracts/screen.md, One shape per zone).
  const composed = await composeZone(deps, ctx, host, zone.key, undefined, true, {}).catch(() => null); // prettier-ignore
  const view = composed?.views.landscape;
  const feed = await readTourney(deps.sources, ctx).catch(() => null);
  const tournaments = (feed?.tournaments ?? []).map((x) => ({ id: String(x.id), name: String(x.name) })); // prettier-ignore
  return {
    tournaments,
    switches,
    now: view
      ? poolNow(view.regions, view.layout.name, zone.key, nowMs, label, newsMsOf(composed))
      : {},
    shape: shapeOf(composed?.display),
  };
}
