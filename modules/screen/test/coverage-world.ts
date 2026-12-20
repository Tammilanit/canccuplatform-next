/**
 * The world of the zone's input-coverage test (compose-coverage.test.ts, #1154): every source a
 * box type reads, with something in it, and one zone per box type that draws that type alone.
 */
import { withTenant } from "@lanstage/kit";
import { readAssets } from "../src/assets/reader.js";
import { keepPresence } from "../src/compose/stats.js";
import { applyFoodEvent } from "../src/compose/food.js";
import { noSources } from "../src/compose/sources.js";
import type {
  BotGameHours,
  BotPlaying,
  BotVoice,
  Sources,
  ThemeNow,
} from "../src/compose/sources.js";
import { composeZone } from "../src/compose/state.js";
import type { ComposeDeps, ZoneComposed, ZoneRow } from "../src/compose/state.js";
import type { TourneyFeed } from "../src/compose/tourney.js";
import type { AgendaItem, AgendaNow, CheckinCode, VenueInfo } from "../src/compose/widgets.js";
import type { WidgetEntry } from "../src/compose/layouts.js";
import { MemoryFanout, MemoryZoneStore } from "../src/push/store.js";
import { tickRunner } from "../src/tick/run.js";
import { context } from "./helpers.js";
import type { Harness } from "./helpers.js";

/**
 * The real time, at the half second: a photo's `created_at` is the database's clock and its pop
 * slot lasts 10 s, so the slot opens now or a few seconds on; and no time this test names falls
 * on the hour, when the line moves.
 */
export const NOW = Math.floor(Date.now() / 1000) * 1000 + 500;
export const MIN = 60_000;
export const iso = (ms: number): string => new Date(ms).toISOString();

export const CTX = context("alpha", { flags: { "screen.photos": true } });
export const HOST = "alpha.test";
export const ADMIN = { host: HOST, session: "admin" };

const item = (id: string, kind: string, starts: number, ends: number | null): AgendaItem => ({
  id,
  title: `Demo ${kind}`,
  kind,
  starts_at: iso(starts),
  ends_at: ends === null ? null : iso(ends),
  delay_minutes: 0,
  location: null,
  visibility: "public",
});

/** What the other modules answer; a test changes a field to change a source. */
export interface World {
  agenda: AgendaNow;
  agendaDay: AgendaItem[];
  venue: VenueInfo;
  theme: ThemeNow;
  checkin: CheckinCode;
  checkins: number;
  playing: BotPlaying;
  voice: BotVoice;
  gameHours: BotGameHours;
  tourney: TourneyFeed;
}

/** The cup in 90 minutes; quiet hours in 45, so the day winds down now ("Today in numbers"). */
export function world(): World {
  const cup = item("cup", "tournament", NOW + 90 * MIN, NOW + 180 * MIN);
  return {
    agenda: { current: [], next: [cup] },
    agendaDay: [item("quiet", "quiet_hours", NOW + 45 * MIN, NOW + 120 * MIN), cup],
    venue: {
      wifi: [{ ssid: "demo-wifi", password: null, note: null, visibility: "public" }],
      floor_plan: null,
    },
    theme: {
      revision: 1,
      tokens_css_url: "/theming/a/tokens.css",
      css_url: null,
      logo_url: "/theming/a/logo.svg",
      layouts: [],
      templates: [],
      embeds: [{ name: "demo", frame_url: "https://embed.example/demo" }],
    },
    checkin: {
      purpose: "arrival",
      code: "abcdefghijklmnopqrstuv",
      url: "/notify/check-in?p=arrival&c=abcdefghijklmnopqrstuv",
      valid_until: iso(NOW + 26 * MIN),
      rotates_at: iso(NOW + 25 * MIN),
    },
    checkins: 12,
    playing: {
      available: true,
      as_of: iso(NOW),
      games: [{ game_id: "g_1", name: "Demo Game", player_count: 5 }],
    },
    voice: {
      available: true,
      as_of: iso(NOW),
      channels: [{ channel_id: "c_1", name: "Lobby", member_count: 3 }],
    },
    gameHours: {
      since: iso(NOW - 24 * 60 * MIN),
      window_hours: 96,
      games: [{ game_id: "g_1", name: "Demo Game", player_hours: 40, previous_rank: 1 }],
      others_hours: 5,
      total_hours: 45,
    },
    tourney: {
      phase: null,
      bracket: { matches: [{ id: "m_1", round: 1, a: "Team A", b: "Team B" }] },
      leaderboard: { rows: [{ name: "Team A", points: 3 }] },
      progress: { matches_done: 1, matches_total: 4 },
      finalists: { cards: [{ name: "Team A" }] },
      spotlights: { cards: [{ name: "Player A" }] },
      stat_highlights: { title: "Most kills", value: 12 },
      rivalry: { a: "Team A", b: "Team B" },
      climber: { name: "Team B", from: 4, to: 2 },
      recap: { session: "Groups", text: "Team A won" },
      best_moments: { items: [{ title: "Clutch" }] },
      changes_at: null,
    },
  };
}

export function sourcesOf(w: World): Sources {
  const answer = <T>(value: T) => Promise.resolve(value);
  return {
    ...noSources,
    agendaNow: () => answer(w.agenda),
    agendaItems: () => answer(w.agendaDay),
    agendaDay: () => answer(w.agendaDay),
    venueInfo: () => answer(w.venue),
    theme: () => answer(w.theme),
    themeRevision: () => answer(w.theme),
    event: () => answer({ name: "Demo Event" }),
    checkinCode: () => answer(w.checkin),
    checkinCount: () => answer(w.checkins),
    botPlaying: () => answer(w.playing),
    botVoice: () => answer(w.voice),
    botGameHours: () => answer(w.gameHours),
    tournamentScreen: () => answer(w.tourney),
  };
}

/** Each type's entry, with the props or the embed it needs to draw. */
const entryOf = (type: string): WidgetEntry => {
  if (type === "qr") return { widget: type, props: { url: "/notify/", label: "The event hub" } };
  if (type === "embed") return { widget: type, embed: "demo" };
  return { widget: type };
};

/**
 * A zone that draws `type` alone: Hero's hero box, the header and the rail hidden. The playlist's
 * is `main`, where the push goes.
 */
export const zoneFor = (type: string): ZoneRow => ({
  key: type === "playlist" ? "main" : `z_${type}`,
  name: type,
  layout_id: "hero",
  regions: { header: { hidden: true }, rail: { hidden: true }, hero: { widgets: [entryOf(type)] } },
  header: null,
  hub_qr: "rotate",
  hero_region: null,
  grow_for_showcase: false,
  sound: { enabled: false, device_id: null },
  epoch: "2026-01-01T00:00:00.000Z",
});

/** Sets up the database and Valkey of the world, and gives the zone's composer; `settings`: the Screens settings it reads. */
export async function setUp(h: Harness, w: World, settings: Record<string, unknown> = {}) {
  h.clock.now = NOW;
  const deps = {
    db: h.db,
    kv: h.kv,
    sources: sourcesOf(w),
    settings: { ensure: () => Promise.resolve(), get: (k: string, fallback: unknown) => k in settings ? settings[k] : fallback }, // prettier-ignore
    bundles: { current: "test", available: () => Promise.resolve(["test"]) },
    zones: new MemoryZoneStore(new MemoryFanout()),
    now: () => h.clock.now,
  } as unknown as ComposeDeps;
  await keepPresence(h.kv, "alpha", presence(NOW - 30_000, 40));
  // Pizza's Order as its event carries it: placed 20 min ago, due in 40, so late then.
  const order = { id: "o7", seq: 7, state: "placed", pizzeria: { name: "Demo Pizzeria" }, placed_at: iso(NOW - 20 * MIN), estimate_at: iso(NOW + 40 * MIN), revision: 1 }; // prettier-ignore
  const event = { id: "e7", type: "pizza.order.placed", version: 1, time: iso(NOW - 20 * MIN), source: "pizza", tenant: "alpha", data: { order } }; // prettier-ignore
  await withTenant("alpha", () => applyFoodEvent(h.db, event));
  const compose = async (type: string): Promise<ZoneComposed> => {
    const out = await withTenant("alpha", () =>
      composeZone(deps, CTX, HOST, zoneFor(type).key, zoneFor(type)),
    );
    if (out === null) throw new Error(`no composition for ${type}`);
    return out;
  };
  return { compose };
}

export const presence = (at: number, online: number) => ({
  at,
  interval_seconds: 60,
  members: 200,
  online,
  in_voice: 3,
});

/** One run of the tick, which stores what each zone's playlist plays. */
export const tick = (h: Harness) =>
  tickRunner({
    db: h.db,
    kv: h.kv,
    bus: h.bus,
    audit: () => Promise.resolve(),
    settings: { ensure: () => Promise.resolve(), get: (_key, fallback) => fallback },
    assets: readAssets,
    tenantById: () => Promise.resolve(CTX),
    now: () => h.clock.now,
  })();
