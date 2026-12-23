/**
 * Late numbers (#1493, E1; contracts/screen.md, Widgets, Late numbers): the bot's boxes keep their
 * values, dimmed with "as of 19:40", 2 minutes after its last count, and leave 15 minutes after it,
 * so their region closes up; the hall never reads an error.
 */
import { tenantKey, withTenant } from "@lanstage/kit";
import type { Event, TenantContext } from "@lanstage/kit";
import { beforeEach, describe, expect, it } from "vitest";
import {
  BOT_GONE_MS,
  BOT_LATE_MS,
  botLateOf,
  freshChangesAt,
  freshnessOf,
  keepBotCount,
  readBotCounted,
  staleAfterOf,
} from "../src/compose/fresh.js";
import { readNowPlaying } from "../src/compose/bot-live.js";
import { contentFacts } from "../src/compose/content.js";
import type { ContentDeps } from "../src/compose/content.js";
import type { BotPlaying, Sources } from "../src/compose/sources.js";
import { noSources } from "../src/compose/sources.js";
import { viewOf } from "../src/compose/widgets.js";
import type { ZoneFacts } from "../src/compose/widgets.js";
import { MemoryKv } from "../src/kv.js";
import { PushHub } from "../src/push/hub.js";
import type { HubDeps } from "../src/push/hub.js";
import { MemoryFanout } from "../src/push/store.js";

// 19:40 in Helsinki.
const T0 = Date.parse("2026-03-14T17:40:00Z");
const MIN = 60_000;
const HOURS = Array.from({ length: 6 }, (_, i) => ({ time_text: `${String(14 + i)}:00`, value: 100 + i })); // prettier-ignore

/** A zone's facts at `nowMs`, the presence feed last counted at `presence`, voice at `voice`. */
const facts = (nowMs: number, presence?: number, voice = presence): ZoneFacts =>
  ({
    now: new Date(nowMs),
    timeZone: "Europe/Helsinki",
    origin: "https://demo.test",
    eventName: "Demo",
    logoUrl: null,
    agenda: null,
    venue: null,
    ticker: { text: null, until: null, source: null },
    phase: "evening",
    stats: { online: 231, online_trend: "up", in_voice: 64, online_peak: { count: 248, at: "x", time_text: "18:40" }, checked_in: 164, checked_in_trend: "up" }, // prettier-ignore
    // Hours of counts, so the activity graph is drawn.
    presence: { online: HOURS, in_voice: HOURS },
    voice: { rooms: [{ name: "Lobby", member_count: 14, move: "up", moved: 2 }] },
    playing: { available: true, games: [{ game_id: "g_1", name: "Demo Racer", players: 18, trend: "up", move: "new" }] }, // prettier-ignore
    topGames: { window_hours: 96, games: [{ game_id: "g_1", name: "Demo Racer", rank: 1, hours: 41, level: 10, move: "up", moved: 3, tag: "rising" }, { game_id: "g_2", name: "Demo Chess", rank: 2, hours: 12, level: 3, tag: "new" }] }, // prettier-ignore
    botLate: {
      ...(presence === undefined ? {} : { presence: botLateOf(presence, nowMs) }),
      ...(voice === undefined ? {} : { voice: botLateOf(voice, nowMs) }),
    },
  }) as unknown as ZoneFacts;

describe("how late the bot's numbers are", () => {
  it("is live for 2 minutes, late until 15, then gone", () => {
    expect(freshnessOf(T0, T0 + BOT_LATE_MS)).toBe("live");
    expect(freshnessOf(T0, T0 + BOT_LATE_MS + 1)).toBe("late");
    expect(freshnessOf(T0, T0 + BOT_GONE_MS)).toBe("late");
    expect(freshnessOf(T0, T0 + BOT_GONE_MS + 1)).toBe("gone");
    expect(BOT_LATE_MS).toBe(2 * MIN);
    expect(BOT_GONE_MS).toBe(15 * MIN);
  });

  it("is a fact of the zone only once late, the same until the boxes leave", () => {
    expect(botLateOf(T0, T0 + MIN)).toBeUndefined();
    expect(botLateOf(null, T0)).toBeUndefined();
    expect(botLateOf(T0, T0 + 3 * MIN)).toEqual({ as_of: T0, state: "late" });
    expect(botLateOf(T0, T0 + 14 * MIN)).toEqual(botLateOf(T0, T0 + 3 * MIN));
    expect(botLateOf(T0, T0 + 16 * MIN)).toEqual({ as_of: T0, state: "gone" });
  });

  it("builds the zone again when the boxes dim and when they leave", () => {
    expect(freshChangesAt(T0, T0 + MIN)).toBe(T0 + BOT_LATE_MS + 1);
    expect(freshChangesAt(T0, T0 + 3 * MIN)).toBe(T0 + BOT_GONE_MS + 1);
    expect(freshChangesAt(T0, T0 + 16 * MIN)).toBeNull();
  });
});

describe("the bot's boxes when its counts are late", () => {
  const types = ["stats", "voice_rooms", "now_playing", "top_games", "activity_graph"];

  it("draws them live with no mark while the counts come", () => {
    for (const type of types) {
      const view = viewOf(type, {}, facts(T0 + MIN, T0));
      expect(view.stale).toBe(false);
      expect(view).not.toHaveProperty("as_of_text");
    }
    expect(viewOf("stats", {}, facts(T0 + MIN, T0))).toMatchObject({ online_trend: "up" });
  });

  it("keeps the values dimmed with the time of the last count, and no arrow", () => {
    const late = facts(T0 + 3 * MIN, T0);
    for (const type of types) {
      const view = viewOf(type, {}, late);
      expect(view.stale).toBe(true);
      expect(view.empty).toBe(false);
      expect(view).toMatchObject({ as_of: new Date(T0).toISOString(), as_of_text: "as of 19:40" });
    }
    const stats = viewOf("stats", {}, late);
    expect(stats).toMatchObject({ online: 231, in_voice: 64 });
    expect(stats).not.toHaveProperty("online_trend");
    // Notify's check-ins are not the bot's: their arrow stays (the player leaves them undimmed).
    expect(stats).toMatchObject({ checked_in: 164, checked_in_trend: "up" });
    const graph = viewOf("activity_graph", {}, late);
    expect(graph.metric).toBe("online");
    expect(graph.points).toHaveLength(HOURS.length);
    const rooms = viewOf("voice_rooms", {}, late).rooms as Record<string, unknown>[];
    expect(rooms[0]).toEqual({ name: "Lobby", member_count: 14 });
    const games = viewOf("now_playing", {}, late).games as Record<string, unknown>[];
    expect(games[0]).toEqual({ game_id: "g_1", name: "Demo Racer", players: 18 });
    const top = viewOf("top_games", {}, late).games as Record<string, unknown>[];
    expect(top[0]).toEqual({ game_id: "g_1", name: "Demo Racer", rank: 1, hours: 41, level: 10 });
    // A new game's tag says what changes now, as an arrow does (#1493, the PO).
    expect(top[1]).toEqual({ game_id: "g_2", name: "Demo Chess", rank: 2, hours: 12, level: 3 });
  });

  it("leaves the hot game's flame and rise off a late Playing now (#1514)", () => {
    const hot = { game_id: "g_1", name: "Demo Racer", players: 18, trend: "up", hot: true, rise_by: 6 }; // prettier-ignore
    const marked = (f: ZoneFacts) => ({ ...f, playing: { available: true, games: [hot] } }) as ZoneFacts; // prettier-ignore
    const late = viewOf("now_playing", {}, marked(facts(T0 + 3 * MIN, T0))).games as Record<string, unknown>[]; // prettier-ignore
    expect(late[0]).toEqual({ game_id: "g_1", name: "Demo Racer", players: 18 });
    const live = viewOf("now_playing", {}, marked(facts(T0 + MIN, T0))).games as Record<string, unknown>[]; // prettier-ignore
    expect(live[0]).toEqual(hot);
  });

  // The chat graph counts messages by the hour (bot.md, Counts), not the presence minute (#1514).
  it("dates a graph by its own metric's feed: chat by none", () => {
    const chat = { metric: "messages" };
    const withChat = (f: ZoneFacts) => ({ ...f, presence: { ...f.presence, messages: HOURS } }) as ZoneFacts; // prettier-ignore
    for (const at of [T0 + 3 * MIN, T0 + 16 * MIN]) {
      const view = viewOf("activity_graph", chat, withChat(facts(at, T0)));
      expect(view).toMatchObject({ metric: "messages", stale: false, empty: false });
      expect(view).not.toHaveProperty("as_of_text");
    }
    for (const metric of ["online", "in_voice"])
      expect(viewOf("activity_graph", { metric }, facts(T0 + 3 * MIN, T0))).toMatchObject({ stale: true, as_of_text: "as of 19:40" }); // prettier-ignore
    expect(staleAfterOf("activity_graph", chat)).toBeNull();
    expect(staleAfterOf("activity_graph", {})).toBe(120);
    expect(staleAfterOf("stats", {})).toBe(120);
    expect(staleAfterOf("clock", {})).toBeNull();
  });

  it("dates each box by its own feed, so a feed that stops alone is late alone", () => {
    const presenceOff = facts(T0 + 3 * MIN, T0 - 10 * MIN, T0 + 2 * MIN);
    for (const type of ["stats", "now_playing", "top_games"])
      expect(viewOf(type, {}, presenceOff)).toMatchObject({ stale: true, as_of_text: "as of 19:30" }); // prettier-ignore
    expect(viewOf("voice_rooms", {}, presenceOff).stale).toBe(false);
    const voiceOff = facts(T0 + 3 * MIN, T0 + 2 * MIN, T0);
    expect(viewOf("voice_rooms", {}, voiceOff)).toMatchObject({ stale: true, as_of_text: "as of 19:40" }); // prettier-ignore
    expect(viewOf("stats", {}, voiceOff)).toMatchObject({ stale: false, online_trend: "up" });
    expect(viewOf("voice_rooms", {}, facts(T0 + 16 * MIN, T0 + 15 * MIN, T0)).empty).toBe(true);
    expect(viewOf("stats", {}, facts(T0 + 16 * MIN, T0 + 15 * MIN, T0)).empty).toBe(false);
  });

  it("leaves them empty 15 minutes after the last count, so their box gives its space away", () => {
    const gone = facts(T0 + 16 * MIN, T0);
    for (const type of types.filter((t) => t !== "stats")) expect(viewOf(type, {}, gone).empty).toBe(true); // prettier-ignore
    // Right now keeps Notify's check-ins alone, live; with none it leaves too.
    const stats = viewOf("stats", {}, gone);
    expect(stats).toMatchObject({ empty: false, stale: false, checked_in: 164, checked_in_trend: "up" }); // prettier-ignore
    expect(stats).not.toHaveProperty("online");
    expect(stats).not.toHaveProperty("as_of_text");
    const none = { ...gone, stats: { ...gone.stats, checked_in: 0 } } as ZoneFacts;
    expect(viewOf("stats", {}, none).empty).toBe(true);
  });

  it("leaves every other widget alone", () => {
    const view = viewOf("clock", {}, facts(T0 + 16 * MIN, T0));
    expect(view.stale).toBe(false);
    expect(view).not.toHaveProperty("as_of_text");
  });

  it("draws the bot's boxes as before for an event whose bot never counted", () => {
    const view = viewOf("stats", {}, facts(T0 + 16 * MIN));
    expect(view).toMatchObject({ stale: false, empty: false, online: 231 });
  });
});

describe("the bot's last count", () => {
  const event = (type: string, data: Record<string, unknown>): Event =>
    ({ id: "e1", source: "bot", type, tenant: "alpha", data, version: 1 }) as unknown as Event;
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

  it("is the newest count heard of each feed, never moved back by an older one", async () => {
    const kv = new MemoryKv(() => T0);
    const hub = new PushHub({ kv, fanout: new MemoryFanout(), tenantChanged: () => undefined, now: () => T0 } as unknown as HubDeps); // prettier-ignore
    const at = (ms: number) => new Date(ms).toISOString();
    const presence = { interval_seconds: 60, members: 9, online: 3, idle: 0, dnd: 0, in_voice: 1 };
    hub.handleEvent(event("bot.presence.counted", { ...presence, counted_at: at(T0 - MIN) }));
    await settle();
    const read = (feed: "presence" | "voice") =>
      withTenant("alpha", () => readBotCounted(kv, feed));
    expect(await read("presence")).toBe(T0 - MIN);
    expect(await read("voice")).toBeNull();
    hub.handleEvent(event("bot.voice.counted", { counted_at: at(T0), interval_seconds: 60, rooms: [] })); // prettier-ignore
    await settle();
    expect(await read("voice")).toBe(T0);
    expect(await read("presence")).toBe(T0 - MIN);
    await withTenant("alpha", () => keepBotCount(kv, "alpha", "voice", T0 - 5 * MIN));
    expect(await read("voice")).toBe(T0);
    const key = await withTenant("alpha", () => Promise.resolve(tenantKey("screen", "bot", "counted", "voice"))); // prettier-ignore
    expect(key).toContain("alpha");
  });
});

describe("Playing now while the bot's client is not ready", () => {
  const answers: (BotPlaying | null)[] = [];
  const sources: Sources = { ...noSources, botPlaying: () => Promise.resolve(answers.shift() ?? null) }; // prettier-ignore
  const racing: BotPlaying = { available: true, as_of: "", games: [{ game_id: "g_1", name: "Demo Racer", player_count: 18 }] }; // prettier-ignore
  const out: BotPlaying = { available: false, as_of: null, games: [] };
  /** A read at `nowMs`, the event's presence feed last counted at `asOf`. */
  const read = (kv: MemoryKv, nowMs: number, asOf: number) =>
    withTenant("alpha", async () => {
      await keepBotCount(kv, "alpha", "presence", asOf);
      return readNowPlaying(kv, sources, "alpha", nowMs);
    });
  const history = (kv: MemoryKv, nowMs: number) =>
    withTenant("alpha", () => kv.live(tenantKey("screen", "playing", "counts"), nowMs));
  beforeEach(() => {
    answers.length = 0;
  });

  it("keeps the last answer once the counts are late, for 15 minutes from it", async () => {
    const kv = new MemoryKv(() => T0);
    answers.push(racing, out);
    expect((await read(kv, T0, T0)).view).toMatchObject({ games: [{ players: 18 }] });
    const late = await read(kv, T0 + 3 * MIN, T0);
    expect(late.view).toMatchObject({ games: [{ name: "Demo Racer", players: 18 }] });
    // Read again 2 minutes after this read, as ever.
    expect(late.changesAt).toBe(T0 + 5 * MIN);
    expect((await read(kv, T0 + 16 * MIN, T0)).view).toBeNull();
  });

  it("keeps an answer only 5 minutes while the counts are live and the read fails, as before", async () => {
    const kv = new MemoryKv(() => T0);
    answers.push(racing, null);
    await read(kv, T0, T0);
    expect((await read(kv, T0 + 6 * MIN, T0 + 6 * MIN)).view).toBeNull();
  });

  it("keeps an answer through a not available read before the counts are late, for its 5 minutes", async () => {
    const kv = new MemoryKv(() => T0);
    answers.push(racing, out, out);
    await read(kv, T0, T0);
    // Just after the gateway dropped: the count is still live, the bot already not ready.
    expect((await read(kv, T0 + 2 * MIN, T0 + MIN)).view).toMatchObject({ games: [{ name: "Demo Racer" }] }); // prettier-ignore
    expect((await read(kv, T0 + 6 * MIN, T0 + 6 * MIN)).view).toBeNull();
  });

  it("is empty while the bot is not ready and no answer of it is kept", async () => {
    const kv = new MemoryKv(() => T0);
    answers.push(out);
    expect((await read(kv, T0, T0)).view).toBeNull();
  });

  it("adds no late read to the arrows' counts", async () => {
    const kv = new MemoryKv(() => T0);
    const more: BotPlaying = {
      ...racing,
      games: [{ game_id: "g_1", name: "Demo Racer", player_count: 25 }],
    };
    answers.push(racing, more);
    await read(kv, T0, T0);
    expect(await history(kv, T0)).toHaveLength(1);
    expect((await read(kv, T0 + 3 * MIN, T0)).view).toMatchObject({ games: [{ players: 25 }] });
    expect(await history(kv, T0 + 3 * MIN)).toHaveLength(1);
  });
});

describe("Playing now's late answer, shared by every zone of the event", () => {
  const racing: BotPlaying = { available: true, as_of: "", games: [{ game_id: "g_1", name: "Demo Racer", player_count: 18 }] }; // prettier-ignore
  const out: BotPlaying = { available: false, as_of: null, games: [] };

  it("stays dimmed with its games when a zone of the hot game alone reads between its builds", async () => {
    const answers: BotPlaying[] = [racing, out, out];
    const clock = { now: T0 };
    const kv = new MemoryKv(() => clock.now);
    const deps = {
      kv,
      sources: { ...noSources, botPlaying: () => Promise.resolve(answers.shift() ?? null) },
      db: { tenant: (fn: (c: unknown) => unknown) => fn({ query: () => Promise.resolve({ rows: [] }) }) }, // prettier-ignore
    } as unknown as ContentDeps;
    const ctx = { tenant_id: "alpha", flags: {}, time_zone: "Europe/Helsinki" } as unknown as TenantContext; // prettier-ignore
    const build = (types: string[], at: number) => {
      clock.now = at;
      return withTenant("alpha", () => contentFacts(deps, ctx, "main", new Set(types), [], at, true)); // prettier-ignore
    };
    const playing = async (at: number) => viewOf("now_playing", {}, { ...facts(at), ...(await build(["now_playing"], at)).facts }); // prettier-ignore
    await withTenant("alpha", () => keepBotCount(kv, "alpha", "presence", T0));
    expect(await playing(T0)).toMatchObject({ stale: false, games: [{ name: "Demo Racer" }] });
    expect(await playing(T0 + 3 * MIN)).toMatchObject({ stale: true, as_of_text: "as of 19:40", games: [{ name: "Demo Racer" }] }); // prettier-ignore
    // The hot game's zone draws no box dated by the presence count, and reads the bot all the same.
    await build(["hot_game"], T0 + 5 * MIN);
    expect(answers).toHaveLength(0);
    expect(await playing(T0 + 5 * MIN + 10_000)).toMatchObject({ stale: true, games: [{ name: "Demo Racer" }] }); // prettier-ignore
  });
});
