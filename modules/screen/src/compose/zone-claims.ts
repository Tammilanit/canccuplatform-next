/**
 * A zone's regions with its claims placed (contracts/screen.md, Moments drive it: claims; The hero
 * role and the showcase): a pure function of the zone, its layout, the sources and the active
 * overrides, so every screen of a zone agrees and the rules are tested without a stack.
 */
import { spotlightClaim } from "./spotlight-claim.js";
import { finalsClaim } from "./finals-claim.js";
import { announceClaim, asideOf } from "./announce.js";
import { buildRegions } from "./build.js";
import type { BuildInput, RegionView } from "./build.js";
import { placeClaims } from "./claims.js";
import { isFood } from "./food.js";
import type { Override, Placement } from "./claims.js";
import type { Layout } from "./layouts.js";
import { roleOf } from "./layouts.js";
import { heroShare, isShowcase } from "./showcase.js";
import type { ZoneFacts } from "./widgets.js";
import { viewOf } from "./widgets.js";

export interface ZoneView extends Placement {
  layout: Layout;
}

/** The layer that draws a kept ticker or header above `_full` (layer 10) and `_overlay` (11). */
const KEPT_TICKER_LAYER = 12;

/**
 * While Pizza is here is on air (a Food claim and an order that has arrived), no automatic box
 * plays Food status: the arrival is told once, by the claim (#918, the product owner's rule). The
 * rule is the pool's "one widget, one content per screen", for a widget showing the hero's news.
 */
function withoutRepeatedNews(
  input: Omit<BuildInput, "showcase">,
  claims: readonly Override[],
): Omit<BuildInput, "showcase"> {
  const arrived = input.facts.food?.orders.some((o) => o.state === "arrived") === true;
  if (!arrived || !claims.some(isFood)) return input;
  const exclude = input.zone.poolExclude ?? [];
  return { ...input, zone: { ...input.zone, poolExclude: [...exclude, "food_status"] } };
}

/**
 * The zone as built, then built again with the showcase when a claim landed in the hero: a claim's
 * place follows roles alone, so the second build places every claim as the first did. A showcase
 * decides the hero's size; only without one does it fill the waiting boxes.
 */
export function placeZone(
  zoneInput: Omit<BuildInput, "showcase">,
  given: readonly Override[],
  grow: boolean,
): ZoneView {
  // A Finals card no longer true is not drawn (#1723): Screen reports it unplaced.
  const shown = given.flatMap((o) => finalsClaim(o, zoneInput.facts) ?? []);
  const untrue = given.filter((o) => !shown.some((x) => x.id === o.id)).map((o) => o.id);
  const input = withoutRepeatedNews(zoneInput, shown);
  const mode = grow ? "grow" : "keep";
  const build = (showcase?: "grow" | "keep") =>
    buildRegions({ ...input, ...(showcase === undefined ? {} : { showcase }) });
  const overrides = mainHero(
    shown.map((o) => hotClaim(spotlightClaim(announceClaim(o, input.facts), input.facts), input.facts)), // prettier-ignore
    build,
    input.zone.regions,
  );
  // The grow rule measures the hero as a claim in it would make it: grown where the zone lets it
  // grow, else at its size, never the plain build's hero that fills waiting boxes for want of one.
  const share = overrides.some((o) => o.hero_min_share !== null)
    ? (({ layout, regions }) => heroShare(regions, layout.grid))(build(mode))
    : undefined;
  const once = (showcase?: "grow" | "keep"): ZoneView => {
    const { layout, regions } = build(showcase);
    const placed = placeClaims(regions, overrides, share === undefined ? {} : { heroShare: share });
    const done = finished(placed.regions, layout, overrides, input.facts);
    return { layout, ...placed, unplaced: [...placed.unplaced, ...untrue], regions: playingOnRail(done, input.facts) }; // prettier-ignore
  };
  const plain = once();
  if (!isShowcase(plain.regions)) return plain;
  return once(mode);
}

const idOf = (game: unknown): unknown =>
  typeof game === "object" && game !== null ? (game as { id?: unknown }).id : undefined;

/**
 * Moments' hot game (its `hot_game` rule) drawn as Screen draws its own (#1265): Screen's fields
 * for the same game (its art, the rise, the bars, the "Follow it" QR, the hold) over the claim's,
 * and the claim covers the `hot_game` widget, so the screen shows one hot game, never two.
 */
export function hotClaim(o: Override, facts: ZoneFacts): Override {
  if (o.template !== "hot_game") return o;
  const covers = o.covers.includes("hot_game") ? o.covers : [...o.covers, "hot_game"];
  const view = viewOf("hot_game", {}, facts);
  // The view's own marks stay out: the claim's are its own (claims.ts).
  const own = Object.fromEntries(Object.entries(view).filter(([k]) => !["qr", "stale", "empty"].includes(k))); // prettier-ignore
  const same = !view.empty && idOf(o.content.game) === idOf(own.game);
  return { ...o, covers, content: same ? { ...o.content, ...own } : o.content };
}

/** A hero this big is the layout's main box (Pulse 0.56, Split 0.49; Dashboard's is 0.14). */
const MAIN_HERO_SHARE = 0.4;

/**
 * A `main_hero` claim (the tournament's story, #1089) asks for the hero before `full` where the
 * hero is the layout's main box: Pulse draws the stories at its hero's size (r2-10d).
 */
function mainHero(
  overrides: Override[],
  build: () => { layout: Layout },
  settings: Record<string, Record<string, unknown>>,
): Override[] {
  if (!overrides.some((o) => o.main_hero === true && o.regions !== null)) return overrides;
  // The layout's own hero, not the plain build's: that one fills the waiting boxes' cells.
  const { layout } = build();
  const hero = layout.regions.find((r) => roleOf(r.id, settings[r.id]?.role) === "hero");
  const share = hero === undefined ? 0 : (hero.area.columns * hero.area.rows) / (layout.grid.columns * layout.grid.rows); // prettier-ignore
  if (share < MAIN_HERO_SHARE) return overrides;
  return overrides.map((o) =>
    o.main_hero === true && o.regions !== null
      ? { ...o, regions: ["hero", ...o.regions.filter((r) => r !== "hero")] }
      : o,
  );
}

/**
 * While the tournament's story holds the hero, Playing now moves to the rail (#1089, r2-10d): the
 * hero's rotation is paused, and the games are what the hall plays around the tournament. A rail
 * keeps its own when the bot has no games to show.
 */
function playingOnRail(regions: RegionView[], facts: ZoneFacts): RegionView[] {
  const hero = regions.find((r) => r.role === "hero");
  const story = hero?.claim;
  if (story == null || story.hidden || !story.override_id.startsWith("tournament:")) return regions;
  const rail = regions.find((r) => r.role === "rail");
  if (rail === undefined || rail.claim !== null) return regions;
  const view = viewOf("now_playing", {}, facts, null);
  if (view.empty) return regions;
  const dwell = rail.widgets[0]?.dwell_seconds ?? 40;
  const widget = { widget: "now_playing", template: null, embed: null, dwell_seconds: dwell, stale_after_seconds: null, view }; // prettier-ignore
  return regions.map((r) =>
    r === rail ? { ...r, rotation: "sequence" as const, order: [0], widgets: [widget] } : r,
  );
}

/** A placed `full` claim's ticker kept running, and its nearby content (#780). */
function finished(
  regions: RegionView[],
  layout: Layout,
  overrides: readonly Override[],
  facts: ZoneFacts,
): RegionView[] {
  const full = regions.find((r) => r.role === "full" && r.claim !== null);
  const claim = full?.claim;
  if (full === undefined || claim == null) return regions;
  const o = overrides.find((x) => x.id === claim.override_id);
  if (o === undefined) return regions;
  const aside = asideOf(claim, o, facts);
  let out = regions.map((r) =>
    r === full && aside != null ? { ...r, claim: { ...claim, aside } } : r,
  );
  if (o.keep_ticker || o.keep_header === true) out = keptEdges(out, layout, o);
  return out;
}

/**
 * `_full` gives up the rows of a kept ticker (#780) or header (#948) where it runs along the grid's
 * whole top or bottom edge; any other kept one is drawn above it, since `_full` can only shrink to
 * a rectangle.
 */
function keptEdges(regions: RegionView[], layout: Layout, o: Override): RegionView[] {
  const { columns, rows } = layout.grid;
  let [first, last] = [1, rows];
  const above = new Set<string>();
  const kept = [
    ["ticker", o.keep_ticker],
    ["header", o.keep_header === true],
  ] as const;
  for (const [role, keep] of kept) {
    const found = regions.filter((r) => r.role === role);
    if (!keep || found.length === 0) continue;
    // A `separate` header is split into a region per part (parts.ts): together they are its area.
    // A ticker counts only alone, as before #948.
    const a = role === "ticker" && found.length > 1 ? undefined : spanOf(found);
    const wide = a !== undefined && a.column === 1 && a.columns === columns;
    if (wide && a.row === 1) first = Math.max(first, a.rows + 1);
    else if (wide && a.row + a.rows - 1 === rows) last = Math.min(last, a.row - 1);
    else above.add(role);
  }
  return regions.map((r) => {
    if (r.id === "_full" && (first > 1 || last < rows))
      return { ...r, area: { column: 1, row: first, columns, rows: last - first + 1 } };
    if (r.role !== null && above.has(r.role)) return { ...r, layer: KEPT_TICKER_LAYER };
    return r;
  });
}

/** The rectangle around the regions' areas. */
function spanOf(found: RegionView[]): RegionView["area"] {
  const [c0, r0] = [Math.min(...found.map((r) => r.area.column)), Math.min(...found.map((r) => r.area.row))]; // prettier-ignore
  const c1 = Math.max(...found.map((r) => r.area.column + r.area.columns));
  const r1 = Math.max(...found.map((r) => r.area.row + r.area.rows));
  return { column: c0, row: r0, columns: c1 - c0, rows: r1 - r0 };
}
