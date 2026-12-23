/**
 * What a zone draws (#1420, the root of #1300): every widget type it can show, counted in one
 * place. The reads (content.ts, sourceTypes), the clock's rebuilds (the header's chips, the food
 * box, the coming hours) and the version (fingerprint.ts) all take it, so a widget a new claim,
 * aside or stage draws is read, rebuilt and hashed once it is counted here. A type left out is
 * read for no box, so its view stays empty or stale with no rebuild planned for it.
 * compose-drawn.test.ts builds every built-in layout under every claim and fails on one.
 */
import { asideWidgets } from "./announce.js";
import type { Override } from "./claims.js";
import { entriesOf } from "./content.js";
import type { ZoneView } from "./zone-claims.js";

/** The widget a claim's template draws as (contracts/screen.md, What a claimed region shows). */
const claimWidget = (template: string): string =>
  template === "pizza_placed" ? "food_status" : template;

/**
 * The types a zone can draw: what its built regions show (Playing now on the rail beside the
 * tournament's story too), every entry of its boxes (a pool box's whole pool, a box waiting for its
 * source), and each claim's template, its steps' and the asides an announcement may carry beside
 * it. A claim counts wherever it lands now (hidden, unplaced, or in the box stage of its arc): its
 * template stays the same through its arc's stages, and it shows in another place once a higher
 * claim ends, which rebuilds the zone with no new read.
 */
export function drawnTypes(
  views: readonly ZoneView[],
  zone: Parameters<typeof entriesOf>[1],
  claims: readonly Override[],
  /** The layout id the zone plays by (box-settings.ts, playsBy). */
  by: string | null = zone.layout_id,
): Set<string> {
  const types = new Set<string>();
  for (const v of views) for (const r of v.regions) for (const w of r.widgets) types.add(w.widget);
  for (const e of entriesOf(views, zone, by)) types.add(e.widget);
  for (const o of claims) {
    types.add(claimWidget(o.template));
    for (const s of o.steps ?? []) types.add(claimWidget(s.template));
    for (const w of asideWidgets(o)) types.add(w);
  }
  return types;
}
