/**
 * The facts behind the Live data list (#1498; live-data.ts): what Screen already keeps of each
 * feed, read with the Live page every time static/studio.js reads it again. The bot is asked
 * itself only while it never counted, to tell a missing server from a bot that is down; the
 * tournament's read is the container's kept one (sources-tourney.ts). A part that cannot be read
 * is named in `unread`, and its line says it can't be checked right now, never an error page.
 */
import { withTenant } from "@lanstage/kit";
import type { TenantContext } from "@lanstage/kit";
import { playingInputOf, readPlayContent } from "../compose/content.js";
import { feedLag } from "../compose/feed-lag.js";
import type { FeedLag } from "../compose/feed-lag.js";
import { loadFood } from "../compose/food.js";
import { BOT_FEEDS, readBotCounted } from "../compose/fresh.js";
import { readMessages } from "../compose/messages.js";
import { playlistNow } from "../compose/playing.js";
import type { Sources } from "../compose/sources.js";
import { presenceFacts, readCounts } from "../compose/stats.js";
import { countedSince, readGameHours } from "../compose/top-games.js";
import { readTourney } from "../compose/tourney.js";
import type { AgendaItem } from "../compose/widgets.js";
import type { Db } from "../db.js";
import type { Settings } from "../health.js";
import type { Kv } from "../kv.js";
import { zoneInputFor } from "../tick/content.js";
import { breakGapSeconds, loadZoneState } from "../tick/run.js";
import { advanceZone } from "../tick/zone.js";
import type { LiveFacts, Part } from "./live-data.js";
import type { ZoneSummary } from "./views.js";

export interface LiveDataDeps {
  db: Db;
  kv: Kv;
  sources: Sources;
  /** The module's own settings: the break gap the tick steps each zone with. */
  settings: Settings;
  log?: { warn(obj: object, msg: string): void } | undefined;
  lag?: FeedLag;
}

async function readBot(
  deps: LiveDataDeps,
  ctx: TenantContext,
  nowMs: number,
): Promise<LiveFacts["bot"]> {
  // The graph counts presence while its feed is on, else chat (stats.ts, presenceFacts).
  const presenceOn = ctx.flags["bot.presence"] !== false;
  const chatOn = !presenceOn && ctx.flags["bot.messages"] !== false;
  // prettier-ignore
  const { presence, voice, counts, chat, fromMs } = await withTenant(ctx.tenant_id, async () => ({
    presence: await readBotCounted(deps.kv, "presence"),
    voice: await readBotCounted(deps.kv, "voice"),
    counts: await readCounts(deps.kv, nowMs),
    chat: chatOn ? await readMessages(deps.kv, nowMs) : [],
    // The graph counts from the bot's statistics reset on, as the screens draw it (compose).
    fromMs: presenceOn || chatOn ? (await readGameHours(deps.kv, deps.sources, ctx.tenant_id, nowMs)).fromMs : -Infinity, // prettier-ignore
  }));
  const last = counts.reduce<(typeof counts)[number] | null>((a, c) => (a === null || c.at > a.at ? c : a), null); // prettier-ignore
  const graph = presenceFacts(countedSince(counts, fromMs), ctx.time_zone, nowMs, countedSince(chat, fromMs)); // prettier-ignore
  const hours = presenceOn ? graph.online.length : chatOn ? (graph.messages?.length ?? 0) : null;
  // Only the feeds that are on tell a bot that never counted: an old count of one switched off
  // says nothing of a server that is not bound (live-data.ts, discord).
  const counted = { presence, voice };
  const on = BOT_FEEDS.filter((feed) => ctx.flags[`bot.${feed}`] !== false);
  const silent = ctx.flags["bot.enabled"] !== false && on.length > 0 && on.every((feed) => counted[feed] === null); // prettier-ignore
  const available = silent ? ((await deps.sources.botPlaying(ctx.tenant_id))?.available ?? null) : null; // prettier-ignore
  return { presence, voice, online: last?.online ?? null, available, hours };
}

async function readStored(
  deps: LiveDataDeps,
  ctx: TenantContext,
  zones: readonly ZoneSummary[],
  nowMs: number,
) {
  await deps.settings.ensure();
  const gap = breakGapSeconds(deps.settings);
  // prettier-ignore
  return deps.db.tenant(async (c) => {
    const food = await loadFood(c);
    const photos =
      ctx.flags["screen.photos"] === true
        ? ((await c.query("SELECT count(*)::int AS n, max(created_at) AS last FROM screen_photos")).rows[0] as { n: number; last: Date | null } | undefined) // prettier-ignore
        : undefined;
    const lists = ((await c.query("SELECT count(*)::int AS n FROM screen_playlists")).rows[0] as { n: number } | undefined)?.n ?? 0; // prettier-ignore
    const idle: string[] = [];
    let playing = 0;
    // Only an event that made a playlist is asked which zones have none to play. Each zone's
    // stored state is stepped to now as its tick would step it, so a playlist scheduled where no
    // screen is paired yet, which no tick has played, counts too (tick/run.ts ticks only those).
    if (lists > 0) {
      const read = await readPlayContent(c, nowMs);
      for (const z of zones) {
        const input = zoneInputFor(read.content, z.key, ctx.time_zone, gap, nowMs);
        const state = advanceZone(await loadZoneState(c, z.key), input, nowMs);
        if (playlistNow(playingInputOf(read, z.key, state), nowMs) === null) idle.push(z.name);
        else playing += 1;
      }
    }
    return {
      food,
      photos: { count: photos?.n ?? 0, lastAt: photos?.last == null ? null : new Date(photos.last).getTime() }, // prettier-ignore
      slideshow: { playlists: lists, idle, playing },
    };
  });
}

async function readTournament(
  deps: LiveDataDeps,
  ctx: TenantContext,
): Promise<LiveFacts["tourney"]> {
  // prettier-ignore
  if (deps.sources.tournamentScreen === undefined || ctx.flags["tournament.enabled"] === false)
    return null;
  const answer = await readTourney(deps.sources, ctx);
  return { answered: answer !== null, lateSince: (deps.lag ?? feedLag).since("tournament", ctx.tenant_id) }; // prettier-ignore
}

/**
 * The items of the run of show this reader may see: the internal read hands Screen every item,
 * crew ones too, and the caller shows each only to those its `visibility` allows (contracts/agenda.md,
 * Reading). As the schedule calendar does, anything not `public` or `attendees` counts as crew.
 */
export function shownTo(
  items: readonly AgendaItem[] | null,
  rights: ReadonlySet<string>,
): AgendaItem[] | null {
  if (items === null) return null;
  if (rights.has("agenda.crew.read")) return [...items];
  return items.filter((i) => i.visibility === "public" || i.visibility === "attendees");
}

/** `agenda`: the run of show as the page read it, already cut to what the reader may see (null: it did not answer). */
export async function readLiveData(
  deps: LiveDataDeps,
  ctx: TenantContext,
  zones: readonly ZoneSummary[],
  agenda: readonly AgendaItem[] | null,
  nowMs: number,
): Promise<LiveFacts> {
  const unread = new Set<Part>();
  const failed =
    <T>(part: Part, fallback: T) =>
    (err: unknown): T => {
      deps.log?.warn({ err, part }, "the Live data list could not read a part");
      unread.add(part);
      return fallback;
    };
  const [bot, stored, tourney] = await Promise.all([
    readBot(deps, ctx, nowMs).catch(failed("bot", { presence: null, voice: null, online: null, available: null, hours: 0 })), // prettier-ignore
    readStored(deps, ctx, zones, nowMs).catch(failed("stored", { food: [], photos: { count: 0, lastAt: null }, slideshow: { playlists: 0, idle: [], playing: 0 } })), // prettier-ignore
    readTournament(deps, ctx).catch(failed("tournament", null)),
  ]);
  return { nowMs, timeZone: ctx.time_zone, flags: ctx.flags, bot, agenda, tourney, ...stored, unread }; // prettier-ignore
}
