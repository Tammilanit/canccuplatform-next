/**
 * The stage and the cards' backgrounds (contracts/screen.md, The stage, Card backgrounds): what the
 * zone's stage shows behind its boxes, the tint a box asks for, and each card's own art with the
 * veil that keeps its text readable. The rules are pure; only the art's read is not (art.ts).
 */
import type { ArtCache, ArtInfo } from "../stage/art.js";
import { scrimOf, veilOf } from "../stage/scrim.js";
import type { ThemeColors } from "../stage/scrim.js";
import type { RegionView } from "./build.js";
import type { MotionPhase } from "./motion.js";
import type { AgendaNow, View } from "./widgets.js";
import { DEFAULT_TIMES } from "./times.js";

/** A box's tint holds this long from its surge's `since`, where its view names no `hold_until`. */
export const TINT_MS = DEFAULT_TIMES.hot_game_seconds * 1000;
/**
 * A surge stamped this far ahead of Screen's clock counts as now: the modules' clocks may differ a
 * little, and nothing recomposes the zone at a `since` still ahead, so the tint would be lost.
 */
const SKEW_MS = 5_000;

export interface Tint {
  region_id: string;
  widget: string;
  until: string;
  art: { url: string; scrim: number } | null;
}

export interface Stage {
  phase: MotionPhase;
  kind: string | null;
  tint: Tint | null;
  /** The current game's blurred art, the stage's steady layer while the hype builds (#787 D10). */
  game: { url: string; scrim: number } | null;
}

/** A box that asks for a tint, before its art is read. */
export interface TintAsk {
  region_id: string;
  widget: string;
  until: number;
  cover_url: unknown;
}

type Views = Record<string, { regions: RegionView[] }>;

const objectOr = (v: unknown): Record<string, unknown> | null =>
  typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;

/** A hot game's view and the region it is drawn in: its widgets, and a claim that shows one. */
function hotGames(views: Views): { region_id: string; view: Record<string, unknown> }[] {
  const out: { region_id: string; view: Record<string, unknown> }[] = [];
  for (const { regions } of Object.values(views)) {
    for (const r of regions) {
      const claim = r.claim;
      if (claim !== null && !claim.hidden && claim.template === "hot_game") {
        const content = objectOr(claim.content);
        if (content !== null) out.push({ region_id: r.id, view: content });
      }
      for (const w of r.widgets) {
        // One the organiser switched off (#787 D3) is in no turn, so it asks for no tint either.
        if (w.widget === "hot_game" && !w.view.empty && w.enabled !== false)
          out.push({ region_id: r.id, view: w.view });
      }
    }
  }
  return out;
}

/**
 * The tint the zone's boxes ask for at `nowMs`: a hot game's surge holds it for 60 s from its
 * `since` (a few seconds ahead counts as now), and the newest surge wins. Null when none holds.
 */
export function tintAsked(views: Views, nowMs: number): TintAsk | null {
  let best: TintAsk | null = null;
  let bestSince = Number.NEGATIVE_INFINITY;
  for (const { region_id, view } of hotGames(views)) {
    const since = typeof view.since === "string" ? Date.parse(view.since) : NaN;
    // The event's `hot_game_seconds` (#1265), as the Director holds the surge.
    const held = typeof view.hold_until === "string" ? Date.parse(view.hold_until) : NaN;
    const until = Number.isFinite(held) ? held : since + TINT_MS;
    if (Number.isNaN(since) || since > nowMs + SKEW_MS || nowMs >= until) continue;
    // Ties keep the first found: the landscape view's region, the same on every screen.
    if (since > bestSince) {
      bestSince = since;
      best = {
        region_id,
        widget: "hot_game",
        until,
        cover_url: objectOr(view.game)?.cover_url ?? null,
      };
    }
  }
  return best;
}

/** The kind of the zone's current public item, the kind tint. */
export function kindOf(agenda: AgendaNow | null): string | null {
  return agenda?.current.find((i) => i.visibility === "public")?.kind ?? null;
}

/** The cover a card shows: a hot game's, a countdown's game's, a tournament session's game's art. */
function coverOf(type: string, view: Record<string, unknown>): unknown {
  // The tournament's phase fills the stage over its game's art (#948; sheet 24, every frame).
  if (type === "tournament") return objectOr(objectOr(view.session)?.game)?.art_url ?? null;
  // Top games wear their leader's art behind the box (#1088, frame r2-10c).
  if (type === "top_games") return Array.isArray(view.games) ? (objectOr(view.games[0])?.cover_url ?? null) : null; // prettier-ignore
  if (type !== "hot_game" && type !== "countdown") return null;
  return objectOr(view.game)?.cover_url ?? null;
}

/** The games of a `now_playing` view, each of which may carry the cover of its own row. */
const gamesOf = (view: Record<string, unknown>): Record<string, unknown>[] =>
  Array.isArray(view.games)
    ? (view.games as unknown[])
        .map(objectOr)
        .filter((g): g is Record<string, unknown> => g !== null)
    : [];

/**
 * Each `now_playing` game's row art (contracts/screen.md, `now_playing`): its large picture itself
 * (#1265, the art order's), with its own width for the player's choice by the drawn width, where
 * the cover could be read. A game without one gets the player's own art (player/src/game-art.ts).
 */
function withGameArt<V extends Record<string, unknown>>(view: V, art: Art): V {
  if (gamesOf(view).every((g) => g.cover_url === undefined)) return view;
  const games = gamesOf(view).map(({ cover_url, cover_width, ...game }) => {
    const read = typeof cover_url === "string" && art.has(cover_url);
    const width = typeof cover_width === "number" ? { art_width: cover_width } : {};
    return read ? { ...game, art_url: cover_url, ...width } : game;
  });
  return { ...view, games };
}

/** Every distinct cover the zone's cards and its tint would show. */
function coversOf(views: Views, tint: TintAsk | null): string[] {
  const urls = new Set<string>();
  const add = (u: unknown): void => {
    if (typeof u === "string") urls.add(u);
  };
  if (tint !== null) add(tint.cover_url);
  for (const { regions } of Object.values(views)) {
    for (const r of regions) {
      for (const w of r.widgets) {
        add(coverOf(w.widget, w.view));
        if (w.widget === "now_playing") for (const g of gamesOf(w.view)) add(g.cover_url);
      }
      if (r.idle_view !== null) add(coverOf("countdown", r.idle_view.view));
      if (r.claim !== null) {
        add(coverOf(r.claim.template, objectOr(r.claim.content) ?? {}));
        for (const step of r.claim.steps ?? [])
          add(coverOf(step.template, objectOr(step.content) ?? {}));
      }
    }
  }
  return [...urls];
}

/**
 * The current game's cover (#787 D10): the game of the item a box counts down to, the hero's idle
 * countdown too; null where no countdown names a game. The first found, the same on every screen.
 */
function gameCover(views: Views): string | null {
  for (const { regions } of Object.values(views)) {
    for (const r of regions) {
      // Countdowns only: a hot game's view carries a cover too, but it is not the day's game.
      const shown = r.widgets
        .filter((w) => w.enabled !== false && w.widget === "countdown")
        .map((w) => w.view);
      for (const view of r.idle_view === null ? shown : [...shown, r.idle_view.view]) {
        const url = coverOf("countdown", view);
        if (typeof url === "string") return url;
      }
    }
  }
  return null;
}

type Art = ReadonlyMap<string, ArtInfo>;

function withCard<V extends Record<string, unknown>>(
  type: string,
  view: V,
  art: Art,
  colors: ThemeColors,
): V {
  if (type === "now_playing") return withGameArt(view, art);
  const url = coverOf(type, view);
  const info = typeof url === "string" ? art.get(url) : undefined;
  if (typeof url !== "string" || info === undefined) return view;
  // The large picture's own width, for the player's choice by the drawn width (#1265).
  // The tournament's phase names it on its session's game (#1495, tourney-art.ts).
  const width = objectOr(view.game)?.cover_width ?? objectOr(objectOr(view.session)?.game)?.cover_width; // prettier-ignore
  return { ...view, card_art: { url, veil: veilOf(colors, info.cover), ...(typeof width === "number" ? { width } : {}) } }; // prettier-ignore
}

/** A template and its content, as a claim and each of its steps carry them. */
interface Shown {
  template: string;
  content: unknown;
}

function withShownCard<S extends Shown>(shown: S, art: Art, colors: ThemeColors): S {
  const content = objectOr(shown.content);
  return content === null
    ? shown
    : { ...shown, content: withCard(shown.template, content, art, colors) };
}

/** The views with each card's art (Card backgrounds): set only where its cover could be read. */
export function withCardArt(views: Views, art: Art, colors: ThemeColors): void {
  if (art.size === 0) return;
  for (const v of Object.values(views)) {
    v.regions = v.regions.map((r) => ({
      ...r,
      widgets: r.widgets.map((w) => ({ ...w, view: withCard(w.widget, w.view, art, colors) })),
      idle_view:
        r.idle_view === null
          ? null
          : { ...r.idle_view, view: withCard<View>("countdown", r.idle_view.view, art, colors) },
      // A sequence's steps replace the claim's own content while they run (contracts/screen.md),
      // so each step's card carries its art too.
      claim:
        r.claim === null
          ? null
          : {
              ...withShownCard(r.claim, art, colors),
              steps: r.claim.steps?.map((step) => withShownCard(step, art, colors)) ?? null,
            },
    }));
  }
}

export interface StageInput {
  views: Views;
  phase: MotionPhase;
  agenda: AgendaNow | null;
  nowMs: number;
  /** The event's `stage_art` setting: false keeps the tint's colours without its art. */
  stageArt: boolean;
  colors: ThemeColors;
  /** The event's hostname the covers are read on. */
  hostname: string;
  art: ArtCache | undefined;
}

/**
 * The zone's stage, and its views with their card art. The art of each cover is read once per
 * compose; a cover that cannot be read leaves its card plain and its tint without art.
 */
export async function stageOf(input: StageInput): Promise<{ stage: Stage; covers: string[] }> {
  const ask = tintAsked(input.views, input.nowMs);
  const art = new Map<string, ArtInfo>();
  if (input.art !== undefined) {
    const cache = input.art;
    await Promise.all(
      coversOf(input.views, ask).map(async (url) => {
        const info = await cache.of(input.hostname, url).catch(() => null);
        if (info !== null) art.set(url, info);
      }),
    );
  }
  withCardArt(input.views, art, input.colors);
  const tintArt =
    ask !== null && input.stageArt && typeof ask.cover_url === "string"
      ? art.get(ask.cover_url)
      : undefined;
  const cover = input.stageArt ? gameCover(input.views) : null;
  const gameArt = cover === null ? undefined : art.get(cover);
  return {
    stage: {
      phase: input.phase,
      kind: kindOf(input.agenda),
      tint:
        ask === null
          ? null
          : {
              region_id: ask.region_id,
              widget: ask.widget,
              until: new Date(ask.until).toISOString(),
              art:
                tintArt === undefined
                  ? null
                  : {
                      url: `/api/screen/art/${tintArt.id}.webp`,
                      scrim: scrimOf(input.colors, tintArt.art),
                    },
            },
      game:
        gameArt === undefined
          ? null
          : {
              url: `/api/screen/art/${gameArt.id}.webp`,
              scrim: scrimOf(input.colors, gameArt.art),
            },
    },
    // The art ids drawn: a cover read only later changes what screens draw, so it moves the version.
    covers: [...art.entries()].map(([url, info]) => `${url}=${info.id}`).sort(),
  };
}
