/**
 * The reads behind the content widgets (`playlist`, `photo`, `checkin_qr`), the statistics and the
 * graphs: the zone's stored playback state with the event's content, the photos, notify's code, the
 * counts, the bot's live counts (`voice_rooms`, `now_playing`), its top games (`top_games`) and the
 * milestones the counts reach (`milestone`). The choices themselves are the pure `playlistNow`,
 * `photoWall`, `photoPop`, `statsView` and `milestoneView`.
 */
import type { SqlClient, TenantContext } from "@lanstage/kit";
import { playbackOf, readAssetRows } from "../assets/reader.js";
import { fileUrl } from "../assets/store.js";
import type { AssetRow } from "../assets/store.js";
import type { Db } from "../db.js";
import type { Kv } from "../kv.js";
import { loadContent } from "../tick/content.js";
import type { EventContent } from "../tick/content.js";
import type { ZoneState } from "../tick/zone.js";
import { loadZoneState } from "../tick/run.js";
import { boxSettingsFor } from "./box-settings.js";
import { roleOf } from "./layouts.js";
import { JUMP_ONLY, POOL, boxPixels, fits, poolBox } from "./pool.js";
import { boxWidgets, placedBoxes } from "./boxes.js";
import { playlistNow } from "./playing.js";
import type { AssetFile, PlayingInput } from "./playing.js";
import { POP_MS, photoPop, photoWall, wallKey, wallSettings } from "./photos.js";
import { MILESTONE_HOLD_MS, milestoneView, recordMilestones } from "./milestones.js";
import type { PhotoRow } from "./photos.js";
import type { Layout, Props, WidgetEntry } from "./layouts.js";
import { GRAPH_MIN_HOURS } from "./activity.js";
import { readNowPlaying, readVoice } from "./bot-live.js";
import { BOT_GONE_MS, botFeedsOf, readBotFresh } from "./fresh.js";
import { feedLag } from "./feed-lag.js";
import { readGames } from "./games-read.js";
import { hotOf, playingWithGames } from "./hot-game.js";
import type { GameRead } from "./hot-game.js";
import { readMessages } from "./messages.js";
import { presenceChangesAt, presenceFacts, readCounts, readStats, statsView } from "./stats.js";
import { countedSince, countsFromMs, hoursPlayedOf, readGameHours, topGamesView, withLeaderCover } from "./top-games.js"; // prettier-ignore
import type { BotGameHours, Sources } from "./sources.js";
import type { ZoneFacts } from "./widgets.js";

/**
 * A code whose rotation this clock has already passed (notify's clock a little behind ours) is
 * asked for again this soon, rather than left expired on screen until the next refresh.
 */
export const ROTATE_RETRY_MS = 1000;
const HOUR_MS = 3600_000;
const DAY_MS = 24 * HOUR_MS;

/** The event's content as the tick reads it, with each asset's file for the widget's addresses. */
export interface PlayContent {
  content: EventContent;
  files: ReadonlyMap<string, AssetFile>;
}

export async function readPlayContent(c: SqlClient, nowMs: number): Promise<PlayContent> {
  let rows: AssetRow[] = [];
  // The tick's own read of the content, so the widget plays from exactly what the tick advanced.
  const content = await loadContent(
    c,
    async (client, ids) => {
      rows = await readAssetRows(client, ids);
      return playbackOf(rows);
    },
    nowMs,
  );
  const files = new Map<string, AssetFile>(
    rows.map((r) => [r.id, { url: r.file === null ? r.url : fileUrl(r.file), version: r.version }]),
  );
  return { content, files };
}

export function playingInputOf(read: PlayContent, zoneKey: string, state: ZoneState): PlayingInput {
  const { content, files } = read;
  return {
    zoneKey,
    state,
    playlists: content.playlists,
    breakPlaylists: content.breakPlaylists,
    assets: content.assets,
    files,
  };
}

export async function readPlaying(
  c: SqlClient,
  zoneKey: string,
  nowMs: number,
): Promise<PlayingInput> {
  const read = await readPlayContent(c, nowMs);
  return playingInputOf(read, zoneKey, await loadZoneState(c, zoneKey));
}

export async function readPhotos(c: SqlClient): Promise<PhotoRow[]> {
  const { rows } = await c.query(
    "SELECT id, file, caption, author_name, posted_at, created_at FROM screen_photos",
  );
  return rows.map((r) => ({
    id: r.id as string,
    url: fileUrl(r.file as string),
    caption: r.caption as string | null,
    author_name: r.author_name as string | null,
    posted_at: (r.posted_at as Date).toISOString(),
    created_at: (r.created_at as Date).getTime(),
  }));
}

/** The content widgets the hub's view draws (NOW_TYPES): the others' sources are never read for it. */
const HUB_SOURCES = new Set(["stats", "now_playing", "hot_game"]);

/**
 * The widget types whose sources a build reads: those the zone draws (drawn.ts, drawnTypes), a
 * Moments hot game claim among them (#1412). Without content (the hub's view) only the hub's own.
 */
export function sourceTypes(drawn: ReadonlySet<string>, withContent: boolean): Set<string> {
  const used = new Set(drawn);
  if (!withContent) for (const type of used) if (!HUB_SOURCES.has(type)) used.delete(type);
  return used;
}

/**
 * Every widget entry of the boxes the zone draws in its layouts, as build.ts picks them, also
 * those of a box that waits for its source and so is not in the built regions: its source must
 * be read for it to come back. A hidden box never comes back, so its source is never read.
 */
export function entriesOf(
  views: readonly { layout: Layout }[],
  zone: {
    layout_id: string | null;
    regions: Record<string, Record<string, unknown>>;
    regions_by_layout?: Record<string, Record<string, Record<string, unknown>>>;
  },
  /** The layout id the zone plays by (box-settings.ts, playsBy), so the reads match the boxes drawn. */
  by: string | null = zone.layout_id,
): WidgetEntry[] {
  return views.flatMap((view) => {
    const settings = boxSettingsFor(
      {
        layoutId: zone.layout_id,
        regions: zone.regions,
        regionsByLayout: zone.regions_by_layout ?? {},
      },
      view.layout,
      by,
    );
    // A pool box may play any pool widget and its pin, so their sources are read too (#923 D14).
    return placedBoxes(view.layout, settings).flatMap((r) => {
      const setting = settings[r.id] ?? {};
      if (!poolBox(r, roleOf(r.id, setting.role), setting)) return boxWidgets(r, settings);
      const pin = setting.pin as WidgetEntry | undefined;
      // Like poolPlan: a box too small for any pool widget plays its layout's list, so that
      // list's props are read, not the pool's.
      const box = boxPixels(r.area, view.layout);
      if (!POOL.some((p) => fits(p, box)))
        return [...boxWidgets(r, settings), ...(pin ? [pin] : [])];
      return [
        ...POOL.filter((p) => fits(p, box)).map(({ widget, props }) => ({
          widget,
          ...(props ? { props } : {}),
        })),
        ...r.widgets.filter((e) => JUMP_ONLY.has(e.widget)),
        ...(pin ? [pin] : []),
      ];
    });
  });
}

/** The props of every `photo` entry. */
export const photoProps = (entries: readonly WidgetEntry[]): Props[] =>
  entries.filter((e) => e.widget === "photo").map((e) => e.props ?? {});

/**
 * What "since the doors" counts (#1242): every count from the bot's statistics reset on, whatever
 * its window, for the `hours` milestone, its full screen's line and tiles and its box. `played`:
 * the bot's `total_hours` (#960). The top game's hours only while the window reaches back to the
 * doors, so its sum is theirs; else its name alone, as the bot keeps no game's hours since them.
 */
export function sinceTheDoors(answer: BotGameHours | null, nowMs: number) {
  const game = answer?.games[0];
  // Screen's clock is at or past the read's, so this window starts no earlier than the bot's.
  const whole = answer != null && nowMs - answer.window_hours * HOUR_MS <= countsFromMs(answer);
  return {
    since: answer?.since ?? null,
    played: answer?.total_hours ?? null,
    top_game: game === undefined ? null : { name: game.name, hours: whole ? Math.round(game.player_hours) : null }, // prettier-ignore
  };
}

export interface ContentDeps {
  db: Db;
  kv: Kv;
  sources: Sources;
}

/**
 * The content widgets' facts for the widget types the zone shows (`photos`: the props of each of
 * its `photo` entries), and the next instant one of them changes by itself (a frame ends, the wall
 * turns, the code rotates, a count is due again), so the push channel rebuilds the zone then and
 * its screens get the change as a `widget` message. `writes`: false for a preview, which writes
 * nothing (README, Composed state; #960). `popMs`: how long a photo pops, the event's
 * `photo_pop_seconds` (arc.ts, `holdsOf`); `milestoneMs`: how long a reached mark's card holds
 * (times.ts, `milestoneHoldMs`).
 */
export async function contentFacts(
  deps: ContentDeps,
  ctx: TenantContext,
  zoneKey: string,
  used: ReadonlySet<string>,
  photos: readonly Props[],
  nowMs: number,
  writes: boolean,
  popMs = POP_MS,
  milestoneMs = MILESTONE_HOLD_MS,
): Promise<{ facts: Partial<ZoneFacts>; changesAt: number | null }> {
  const facts: Partial<ZoneFacts> = {};
  const changes: number[] = [];
  // The wall is off unless the event turns it on (flag `screen.photos`).
  const wall = ctx.flags["screen.photos"] === true;
  const counted = wall && used.has("today_numbers");
  const pops = used.has("photo_pop");
  if (used.has("playlist") || used.has("photo") || counted || pops) {
    await deps.db.tenant(async (c) => {
      if (used.has("playlist")) {
        const now = playlistNow(await readPlaying(c, zoneKey, nowMs), nowMs);
        facts.playlist = now?.view ?? null;
        facts.playlistRun = now?.run ?? null;
        if (now !== null) changes.push(now.changesAt);
      }
      const rows = wall && (used.has("photo") || counted || pops) ? await readPhotos(c) : [];
      if (pops) {
        const pop = photoPop(rows, nowMs, popMs);
        facts.photoPop = pop.view;
        if (pop.changesAt !== null) changes.push(pop.changesAt);
      }
      if (counted) facts.photosToday = rows.filter((r) => r.created_at > nowMs - DAY_MS).length;
      if (used.has("photo")) {
        const walls: Record<string, Record<string, unknown> | null> = {};
        for (const props of photos) {
          const settings = wallSettings(props);
          const key = wallKey(settings);
          if (key in walls) continue;
          const now = photoWall(rows, settings, zoneKey, nowMs, popMs);
          walls[key] = now?.view ?? null;
          if (typeof now?.changesAt === "number") changes.push(now.changesAt);
        }
        facts.photos = walls;
      }
    });
  }
  if (used.has("checkin_qr")) {
    // `arrival` only: a tournament's purpose comes with the tournament module's events.
    const code = await deps.sources.checkinCode(ctx.tenant_id, "arrival");
    facts.checkin = code;
    if (code !== null) {
      const rotatesAt = Date.parse(code.rotates_at);
      changes.push(rotatesAt > nowMs ? rotatesAt : nowMs + ROTATE_RETRY_MS);
    }
  }
  const graphs = used.has("activity_graph") || used.has("today_numbers");
  // The bot's top games carry its statistics reset and its oldest kept count, from which the
  // peaks and graphs count too.
  const marks = used.has("milestone");
  // How late each bot feed's numbers are (fresh.ts, #1493): once it has counted, its answers are
  // kept for as long as its boxes may draw them, and the zone is built again when they dim and
  // leave.
  const bot = await readBotFresh(deps.kv, botFeedsOf(used, marks), nowMs);
  if (Object.keys(bot.late).length > 0) facts.botLate = bot.late;
  if (bot.lagSince !== undefined && writes) feedLag.note("bot", ctx.tenant_id, bot.lagSince);
  changes.push(...bot.changes);
  // The 15-minute keep only while the counts are late: live, a read that fails is the read's own
  // trouble, and its answer leaves after 5 minutes as before (kept-read.ts).
  const keepMs = bot.late.presence === undefined ? undefined : BOT_GONE_MS;
  const hours =
    used.has("stats") || graphs || used.has("top_games") || marks
      ? await readGameHours(deps.kv, deps.sources, ctx.tenant_id, nowMs, keepMs)
      : null;
  const fromMs = hours?.fromMs ?? -Infinity;
  if (used.has("top_games") && hours !== null) {
    const view = hours.answer === null ? null : topGamesView(hours.answer);
    // The leader's cover is the catalogue's (L8 A), the read Playing now's art comes from.
    const games = view === null ? null : await readGames(deps.kv, deps.sources, ctx.tenant_id, nowMs, { entries: true, surges: false }); // prettier-ignore
    facts.topGames = withLeaderCover(view, games?.entries ?? null);
    if (games?.changesAt != null) changes.push(games.changesAt);
    if (hours.changesAt !== null) changes.push(hours.changesAt);
  }
  if (used.has("today_numbers") && hours !== null) {
    facts.hoursPlayed = hours.answer === null ? null : hoursPlayedOf(hours.answer);
  }
  // A preview (it writes nothing) is Studio's: a graph still collecting says so there (#987).
  if (used.has("activity_graph") && !writes) facts.collecting = true;
  // The graphs beyond Screen's own 24 hours of counts read the bot's week by the hour (#987).
  if (used.has("activity_graph") && hours !== null) {
    const a = hours.answer;
    facts.activity = a === null ? null : { hours: a.hours ?? [], window_hours: a.window_hours };
    if (hours.changesAt !== null) changes.push(hours.changesAt);
  }
  if (used.has("stats") || graphs) {
    const counts = await readCounts(deps.kv, nowMs);
    // Chat only for the activity graph: "Today in numbers" draws the online hours alone.
    const chat = used.has("activity_graph") ? await readMessages(deps.kv, nowMs) : [];
    if (graphs) {
      const [kept, talk] = [countedSince(counts, fromMs), countedSince(chat, fromMs)];
      const presence = presenceFacts(kept, ctx.time_zone, nowMs, talk);
      facts.presence = presence;
      // A new count rebuilds the zone; once they stop, only the clock moves a drawn graph's bars
      // and labels (#1142). An activity graph under three hours is not drawn, and the clock only
      // takes hours away; "Today in numbers" is read only at wind-down (state.ts).
      const { online, in_voice, messages = [] } = presence;
      const drawn = used.has("today_numbers") || [online, in_voice, messages].some((h) => h.length >= GRAPH_MIN_HOURS); // prettier-ignore
      const changesAt = drawn ? presenceChangesAt(kept, ctx.time_zone, nowMs, talk) : null;
      if (changesAt !== null) changes.push(changesAt);
    }
    if (used.has("stats")) {
      const { kv, sources } = deps;
      const stats = await readStats(kv, sources, ctx.tenant_id, ctx.time_zone, nowMs, counts, fromMs); // prettier-ignore
      facts.stats = stats.view;
      if (stats.changesAt !== null) changes.push(stats.changesAt);
    }
  }
  if (marks) {
    // From the reset on, not the window's sum: a window shorter than the event would miss marks.
    const { played, ...doors } = sinceTheDoors(hours?.answer ?? null, nowMs);
    // The live `online` count, as the Right now box draws it; none once the bot's counts are late
    // (#1493): a mark is reached by a count that is news.
    const counted = bot.late.presence === undefined ? await readCounts(deps.kv, nowMs) : [];
    const live = statsView(counted, null, ctx.time_zone, nowMs)?.online;
    const online = typeof live === "number" ? live : null;
    const counts = { online, hours: played };
    const reached = await deps.db.tenant((c) => recordMilestones(c, counts, nowMs, writes, milestoneMs)); // prettier-ignore
    const card = milestoneView(reached, nowMs, milestoneMs);
    // The doors and the top game, for the full screen's line and facts (#1184, r5-03).
    facts.milestone = card.view === null ? null : { ...card.view, ...doors };
    if (card.changesAt !== null) changes.push(card.changesAt);
    if (hours?.changesAt != null) changes.push(hours.changesAt);
  }
  if (used.has("voice_rooms")) {
    const voiceKeepMs = bot.asOf.voice === null ? undefined : BOT_GONE_MS;
    const voice = await readVoice(deps.kv, deps.sources, ctx.tenant_id, nowMs, voiceKeepMs);
    facts.voice = voice.view;
    if (voice.changesAt !== null) changes.push(voice.changesAt);
  }
  // The hot game names its players from its Playing now row (`names`).
  if (used.has("now_playing") || used.has("hot_game")) {
    const playing = await readNowPlaying(deps.kv, deps.sources, ctx.tenant_id, nowMs);
    facts.playing = playing.view;
    if (playing.changesAt !== null) changes.push(playing.changesAt);
  }
  // The hot game, and Playing now's art and hot row, from the games module (#1265).
  if (used.has("hot_game") || used.has("now_playing")) {
    // Playing now is read beside a hot game too (its names), so its rows are always the catalogue's.
    const wants = { entries: true, surges: true };
    const games = await readGames(deps.kv, deps.sources, ctx.tenant_id, nowMs, wants);
    // A surge outlives its game's ignore or merge in games; the entries say so first.
    const entries = games.entries ?? new Map<string, GameRead>();
    facts.surges = games.surges?.filter((s) => (entries.get(s.game.id)?.status ?? "active") === "active") ?? null; // prettier-ignore
    if (facts.playing !== undefined) facts.playing = playingWithGames(facts.playing, entries, hotOf(facts.surges ?? [])); // prettier-ignore
    if (games.changesAt !== null) changes.push(games.changesAt);
  }
  const future = changes.filter((t) => Number.isFinite(t) && t > nowMs);
  return { facts, changesAt: future.length === 0 ? null : Math.min(...future) };
}
