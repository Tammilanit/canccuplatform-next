/**
 * A zone's composed part, the same for every screen of the zone, and the hub's `NowView` of it
 * (contracts/screen.md, Composed state). A device's own `ScreenState` (its `device` and `sound`)
 * is put together from the stored zone part in src/push/device-state.ts.
 */
import { holdsOf } from "./arc.js";
import { milestoneHoldMs } from "./times.js";
import { milestoneTurn, withMilestone } from "./milestone-full.js";
import { milestoneKindsOf } from "./milestones.js";
import { marksOf } from "./live-marks.js";
import { tickerLook, type TickerLook, type TickerSpeed } from "../ticker/look.js";
import type { Smoothness } from "../zone-input.js";
import type { Bus, Logger, TenantContext } from "@lanstage/kit";
import type { Db } from "../db.js";
import { healthOf, type Settings } from "../health.js";
import type { Kv } from "../kv.js";
import { markNews } from "./news.js";
import { withoutNames } from "./bot-live.js";
import type { CountSource, Orientation, ZoneStore } from "../push/store.js";
import { countsOf } from "./stats.js";
import { foodChangeAt, isFood, loadFood } from "./food.js";
import { tickerNow } from "../ticker/store.js";
import { setupOf, showsName, windowLayoutId, zoneRow } from "./zone-reads.js";
import { stageOf } from "./stage.js";
import type { ArtCache } from "../stage/art.js";
import { themeColors } from "../stage/scrim.js";
import { claimEndAt } from "./claims.js";
import { placeZone, type ZoneView } from "./zone-claims.js";
import { contentFacts, entriesOf, photoProps, sourceTypes } from "./content.js";
import { drawnTypes } from "./drawn.js";
import { displayOf, moodOf, phaseSource } from "./display.js";
import { loadScene, type ZoneScene } from "./scenes.js";
import type { Display } from "./display.js";
import { nextPhaseAt, type MotionLevel, type MotionPhase } from "./motion.js";
import { zonePlay, zonePrefetch, type Play } from "../moments-sound.js";
import { themeLayouts } from "./layouts.js";
import { loadOverrides } from "./overrides.js";
import { windowChangeAt, windowFrom } from "./timeline.js";
import { zoneFingerprint } from "./fingerprint.js";
import { highlightChangeAt, highlightOf } from "./features.js";
import type { HeaderMode, HubQrMode } from "./parts.js";
import { heldBundle } from "../pins/bundles.js";
import type { BundleStore } from "../pins/bundles.js";
import { readPin } from "../pins/store.js";
import { themeFor } from "../pins/look.js";
import type { Sources, ThemeNow } from "./sources.js";
import { foodArcTurn, foodClaim } from "./food-view.js";
import { todayRead } from "./spotlight-claim.js";
import { LIVING, countedTypes, drawnNow, heldWhy, playsBy, sameDraw, shapeDisplay, shapeFor, shapeInput, withHolds } from "./shape.js"; // prettier-ignore
import { forgetShape, readShape } from "./shape-store.js";
import { readTourney, tourneyChangeAt, withTourney } from "./tourney.js";
import { finalsChangeAt, finalsModel } from "./finals.js";
import { removedIn, spokenClaim } from "./spoken.js";
import { struckOfZone } from "./tourney-boxes.js";
import { viewOf, type ZoneFacts } from "./widgets.js";
import { chipsChangeAt } from "./chips.js";
import { agendaAt, lookFor } from "../preview/look.js";
import { switched, switchedView } from "../switches.js";
import type { DraftUse, PreviewLook } from "../preview/look.js";
import { eventLanguage } from "../language.js";
import type { Language } from "@lanstage/kit/i18n";

export { placement, showsName } from "./zone-reads.js";

export interface ComposeDeps {
  db: Db;
  kv: Kv;
  sources: Sources;
  settings: Settings;
  /** Admin's own settings, for the event's language (#1606); English without them. */
  adminSettings?: Settings;
  /**
   * The kept bundles: a pinned one no longer kept is not what screens load. `current` is the
   * platform's, read at every use: a dev deploy moves it while the container runs (#1026).
   */
  bundles: Pick<BundleStore, "available" | "current">;
  /** Each zone's state and change log (src/push/store.ts). */
  zones: ZoneStore;
  /** The stage's game art (src/stage/art.ts); none in the pure tests. */
  art?: ArtCache;
  /** For `screen.claims.changed`; none in the pure tests. */
  bus?: Pick<Bus, "publish">;
  log?: Logger;
  now?: () => number;
}

export interface ZoneRow {
  key: string;
  name: string;
  layout_id: string | null;
  regions: Record<string, Record<string, unknown>>;
  /** Absent in a preview stored before the setting: none (#923 D1). */
  regions_by_layout?: Record<string, Record<string, Record<string, unknown>>>;
  /** Absent in a preview stored before the setting: nothing left out. */
  pool?: { exclude: string[] };
  header: HeaderMode | null;
  hub_qr: HubQrMode;
  /** Absent in a preview stored before the setting: `auto`. */
  screen_name?: "auto" | "always" | "never";
  hero_region: string | null;
  grow_for_showcase: boolean;
  /** Absent in a preview stored before the setting: no pin. */
  motion_level?: MotionLevel | null;
  /** Absent in a preview stored before the setting: the event's pace. */
  ticker_speed?: TickerSpeed | null;
  /** Absent in a preview stored before the setting: `smooth`. */
  smoothness?: Smoothness;
  /** Absent in a preview stored before the setting: on (#1494). */
  show_names?: boolean;
  sound: { enabled: boolean; device_id: string | null };
  epoch: string;
}

/** Until theming serves a revision (the pinned one or the current), the platform defaults. */
export const NO_THEME: ThemeNow = {
  revision: 0,
  tokens_css_url: "/theming/a/tokens.css",
  css_url: null,
  logo_url: null,
  layouts: [],
  templates: [],
};

const origin = (ctx: TenantContext, host: string): string =>
  ctx.primary_hostname === null ? `http://${host}` : `https://${ctx.primary_hostname}`;

/** One orientation's layout, its regions with their claims, and where the claims went. */
export type { ZoneView } from "./zone-claims.js";

export interface ZoneComposed {
  /** Fingerprint of the zone's inputs, the same for every screen of the zone (see zoneFingerprint). */
  fingerprint: string;
  zone: ZoneRow;
  /** Whether the header names the zone (`zone.show_name`). */
  showName: boolean;
  theme: ThemeNow;
  /** The pinned bundle version while it is kept, or null for the platform's. */
  bundle: string | null;
  eventName: string;
  /** The event's language (#1606), the state's `tenant.language`. */
  language: Language;
  /** Landscape and portrait screens of a zone differ in the layout, its regions and so its claims. */
  views: Record<Orientation, ZoneView>;
  ticker: ZoneFacts["ticker"] & TickerLook;
  display: Display;
  /** When a content widget next changes by itself (epoch ms), or null. */
  nextChangeAt: number | null;
  /** The counts its widgets read (ZoneRecord.counts). */
  counts: CountSource[];
  /** Whether a preview's draft was drawn (PreviewLook.themeKey); `none` without one. */
  draft: DraftUse;
  /** Moments' sound for the zone's screens (moments-sound.ts), or null. */
  play: Play | null;
  /** The files Moments asks the zone's screens to keep ahead: its stories' videos (#114). */
  prefetch: string[];
  /** The day's phase now, which Moments' sound gates read (contracts/screen.md, For Moments). */
  phase: MotionPhase;
  /** The zone's scene, whose quiet mode and sound switch the sound gates read in its place. */
  scene: ZoneScene | null;
}

/**
 * Everything of a zone's state that is the same for all its screens, in both orientations.
 * `proposed` stands in for the saved zone (a preview), so it composes even a key no zone has yet.
 */
export async function composeZone(
  deps: ComposeDeps,
  ctx: TenantContext,
  host: string,
  zoneKey: string,
  proposed?: ZoneRow,
  /**
   * False where no screen draws the result (the hub's view, a preview's checks): no content
   * widget but the hub's own (content.ts, sourceTypes), and no stage, so no cover is read for it.
   */
  withContent = true,
  /** Given for every preview, also one of the saved zone at the real time: it writes nothing. */
  previewLook?: PreviewLook,
): Promise<ZoneComposed | null> {
  const preview = previewLook ?? {};
  const real = new Date((deps.now ?? Date.now)());
  const foodOn = ctx.flags["pizza.enabled"] !== false;
  // Claims, pushes, the ticker and the live sources stay as they are now: nobody knows them ahead.
  const at = preview.at == null ? real : new Date(preview.at);
  const stored = await deps.db.tenant(async (c) => {
    const zone = proposed ?? (await zoneRow(c, zoneKey));
    if (zone === null) return null;
    return {
      zone,
      windowLayout: await windowLayoutId(c, zone.key, ctx.time_zone, at),
      ticker: await tickerNow(c, ctx.time_zone, real.getTime()),
      claims: (await loadOverrides(c, zone.key, real.getTime())).map((o) => {
        const rank = preview.ranks?.[o.id];
        return rank === undefined ? o : { ...o, rank };
      }),
      pin: await readPin(c),
      showName: await showsName(c, zone),
      play: await zonePlay(c, zone.key, real.getTime()),
      prefetch: await zonePrefetch(c, zone.key),
      told: await loadScene(c, zone.key),
      food: await loadFood(c),
      shape: await readShape(c, zone.key, zone.epoch),
    };
  });
  if (stored === null) return null;
  const read = switched(stored, ctx);
  const [live, event, agenda, venue, bundle, tourney, lang, finals] = await Promise.all([
    themeFor(deps.sources, ctx.tenant_id, read.pin),
    deps.sources.event(host),
    preview.at == null
      ? deps.sources.agendaNow(ctx.tenant_id, zoneKey)
      : agendaAt(deps.sources, ctx.tenant_id, zoneKey, at.getTime()),
    deps.sources.venueInfo(ctx.tenant_id),
    heldBundle(deps.bundles, read.pin.bundle_version),
    readTourney(deps.sources, ctx, deps.kv, real.getTime()),
    eventLanguage(deps.adminSettings),
    ctx.flags["finals.enabled"] === false ? null : (deps.sources.finals?.(ctx.tenant_id) ?? null),
  ]);
  const { theme, draft } = await lookFor(deps.sources, ctx.tenant_id, live, preview.themeKey);
  const eventName = event?.name ?? ctx.primary_hostname ?? "";
  // The phase and the highlight come before the build: the hero's features read them.
  const all = (await deps.sources.agendaDay?.(ctx.tenant_id)) ?? null;
  const items = phaseSource(all, agenda, zoneKey);
  const { display, motion } = displayOf({
    tokens: theme?.tokens,
    items,
    pin: read.zone.motion_level ?? null,
    settings: deps.settings,
    at: at.getTime(),
    scene: read.told.scene,
    hype: read.told.hype,
  });
  const get = (key: string, fallback: number | boolean) => deps.settings.get(key, fallback);
  const holds = holdsOf(get);
  const facts: ZoneFacts = {
    now: at,
    timeZone: ctx.time_zone,
    origin: origin(ctx, host),
    eventName,
    lang,
    logoUrl: theme?.logo_url ?? null,
    agenda,
    venue,
    ticker: read.ticker,
    embeds: theme?.embeds ?? [],
    phase: motion.phase,
    highlight: highlightOf(items, at.getTime()),
    timeline: items,
    zoneKey,
    // Food off (`pizza.enabled`, on by default): nothing from Food anywhere, neither its box, the
    // coming hours' marks, nor a claim Moments made of an order, which may still run (#918).
    food: {
      orders: foodOn ? read.food : [],
      names: deps.settings.get("food_holder_names", true) !== false,
    },
    tourney: removedIn(struckOfZone(tourney, all, zoneKey), lang),
    finals: finalsModel(finals, at.getTime()),
    holds,
    times: display.times,
    ...(preview.sample === true ? { sample: true } : {}),
  };
  const fed = read.claims.filter((o) => foodOn || !isFood(o));
  const by = playsBy(read.windowLayout, read.told.scene?.layout ?? null, read.zone.layout_id);
  const living = by === LIVING;
  if (!living && read.shape !== null && !previewLook) await deps.db.tenant((c) => forgetShape(c, read.zone.key, read.shape ?? undefined)); // prettier-ignore
  let shaping = drawnNow(living ? read.shape : null, real.getTime());
  const claims = withTourney(fed.map((o) => foodClaim(spokenClaim(o, lang), facts)), facts); // prettier-ignore
  const place = (portrait: boolean): ZoneView =>
    withHolds(
      shaping,
      portrait,
      real.getTime(),
      placeZone(
        {
          zone: setupOf(read.zone),
          windowLayoutId: read.windowLayout,
          sceneLayoutId: read.told.scene?.layout ?? null,
          heroOff: read.told.scene?.hero_off ?? [],
          hypePhase: read.told.hype?.phase ?? tourney?.phase?.hype ?? null,
          themeLayouts: themeLayouts(theme?.layouts),
          portrait,
          facts,
          shapeId: shaping.draw[portrait ? "portrait" : "landscape"],
        },
        withMilestone(claims, facts),
        // A living zone's big moment draws One big (shape.ts), never a grown hero.
        read.zone.grow_for_showcase && !living,
      ),
    );
  const build = (portrait: boolean): ZoneView => switchedView(place(portrait), ctx, read.claims);
  let views = { landscape: build(false), portrait: build(true) };
  // The content widgets' sources are read only for a zone that draws them, so their changes
  // (every frame, photo and code) never move another zone's version. One count (drawn.ts) for
  // the reads, the clock's rebuilds below and the version.
  const entries = entriesOf(Object.values(views), read.zone, by);
  const drawn = drawnTypes(Object.values(views), read.zone, withMilestone(claims, facts), by);
  // Only a clock draws the header's chips (#1122): a zone without one is not rebuilt for them.
  const drawsClock = drawn.has("clock");
  const foodDrawn = drawn.has("food_status");
  const used = sourceTypes(drawn, withContent);
  if (!todayRead(facts.phase, Object.values(views))) used.delete("today_numbers");
  if (living && withContent)
    for (const t of countedTypes(read.zone.pool?.exclude ?? [])) used.add(t);
  // The run of show draws the line as its Hours page (#1088), so its window moves the version too.
  const lineUsed = used.has("agenda_timeline") || used.has("agenda_now");
  if (lineUsed) facts.timelineFrom = windowFrom(at.getTime(), ctx.time_zone);
  // A preview writes nothing (README, Composed state; #960): its views must not move the live ones.
  const switches = { marks: marksOf(get), milestoneKinds: milestoneKindsOf(get) };
  const content = await contentFacts(deps, ctx, zoneKey, used, photoProps(entries), real.getTime(), !previewLook, holds.popMs, milestoneHoldMs(display.times), switches); // prettier-ignore
  // A zone that switched names off (#1494) draws Playing now and the hot game as counts.
  if (read.zone.show_names === false && content.facts.playing != null) content.facts.playing = withoutNames(content.facts.playing); // prettier-ignore
  if (Object.keys(content.facts).length > 0) {
    Object.assign(facts, content.facts);
    views = { landscape: build(false), portrait: build(true) };
  }
  const shaped = living && withContent ? await shapeFor(shapeInput(deps, read, { facts, items, views, theme, writes: !previewLook, previewAt: preview.at != null, nowMs: at.getTime() })) : null; // prettier-ignore
  // A build costs most of a compose, and Moments' moments wait for it: a shape that stays keeps the views.
  const rebuild = shaped !== null && !sameDraw(shaping, shaped);
  if (shaped !== null) shaping = shaped;
  if (rebuild) views = { landscape: build(false), portrait: build(true) };
  if (withContent) display.shape = shapeDisplay(shaped, heldWhy(read, views.landscape.layout.id));
  // Both orientations from one mark, so a zone's screens agree (#923 D10).
  await markNews(
    deps.kv,
    ctx.tenant_id,
    [views.landscape, views.portrait],
    at,
    !previewLook,
    deps.log,
    display.times.news_seconds * 1000,
  );
  const look = tickerLook(deps.settings, read.zone.ticker_speed ?? null);
  const { stage, covers } = withContent
    ? await stageOf({
        views,
        phase: moodOf(read.told.scene, motion.phase),
        agenda,
        nowMs: at.getTime(),
        stageArt: deps.settings.get("stage_art", true) !== false,
        colors: themeColors(theme?.tokens),
        hostname: ctx.primary_hostname ?? host,
        art: deps.art,
      })
    : { stage: null, covers: [] };
  if (stage !== null) display.stage = stage;
  display.smoothness = read.zone.smoothness ?? "smooth";
  // The level's, the phase's, the highlight's and a tint's next change rebuild the zone (a pinned level never names the phase's).
  const tintEnds = stage?.tint == null ? null : Date.parse(stage.tint.until);
  const day = [nextPhaseAt(items, at.getTime()), highlightChangeAt(items, at.getTime())];
  // A claim's end too: the hero a claim grew, and the regions it held, go back only on a rebuild.
  const claimEnds = read.claims.map(claimEndAt);
  // And the sound's catch-up end, so a screen that comes back later no longer gets it.
  const soundEnds = read.play === null ? null : Date.parse(read.play.catch_up_until);
  const changes = [
    content.changesAt,
    lineUsed ? windowChangeAt(at.getTime(), ctx.time_zone) : null,
    motion.next?.at,
    ...day,
    tintEnds,
    ...claimEnds,
    soundEnds,
    tourneyChangeAt(facts),
    finalsChangeAt(finals, at.getTime()),
    foodArcTurn(fed, facts), // Moments' content: the food view drops the last call's `stage`.
    milestoneTurn(facts),
    shaped?.changeAt,
    // The header's chips fall due by the clock alone (#1088): an order's close or estimate, quiet hours.
    drawsClock ? chipsChangeAt(facts.food?.orders ?? [], items, at.getTime(), zoneKey, display.times.chip_lead_minutes * 60_000) : null, // prettier-ignore
    foodDrawn ? foodChangeAt(facts.food?.orders ?? [], at.getTime()) : null,
  ].filter((t) => t != null);
  return {
    fingerprint: zoneFingerprint({
      zone: read.zone,
      windowLayoutId: read.windowLayout,
      theme: { revision: theme?.revision ?? 0, layouts: theme?.layouts ?? [] },
      facts,
      tickerAppearance: look.appearance,
      tickerSpeed: look.speed,
      display,
      claims: read.claims,
      bundle,
      showName: read.showName,
      art: covers,
      play: read.play,
      scene: read.told.scene,
      prefetch: read.prefetch,
      // What the chips say moves with the clock, which the fingerprint leaves out.
      chips: drawsClock ? ((viewOf("clock", {}, facts) as { chips?: unknown[] }).chips ?? []) : [],
      food: foodDrawn ? viewOf("food_status", {}, facts) : null,
      views,
    }),
    zone: read.zone,
    showName: read.showName,
    bundle,
    theme: theme ?? NO_THEME,
    eventName,
    language: lang,
    views,
    ticker: { ...read.ticker, ...look },
    display,
    nextChangeAt: changes.length === 0 ? null : Math.min(...changes),
    counts: countsOf(used),
    draft,
    play: read.play,
    prefetch: read.prefetch,
    phase: motion.phase,
    scene: read.told.scene,
  };
}

export async function isPortrait(kv: Kv, deviceId: string, nowMs: number): Promise<boolean> {
  const view = (await healthOf(kv, [deviceId], nowMs)).get(deviceId);
  const viewport = view?.viewport as { width: number; height: number } | undefined;
  return viewport !== undefined && viewport.height > viewport.width;
}

export const themeView = (t: ThemeNow): Record<string, unknown> => ({
  revision: t.revision,
  tokens_css_url: t.tokens_css_url,
  css_url: t.css_url,
  logo_url: t.logo_url,
  templates: t.templates,
  // The screen's background (theming.md, The two backgrounds); absent from an older theming.
  ...(t.backdrop === undefined ? {} : { backdrop: t.backdrop }),
});
