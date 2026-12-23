/**
 * The bot's live counts on the screens (contracts/screen.md, Widgets: `voice_rooms`,
 * `now_playing`): the public voice rooms from `bot.voice.counted`, or the bot's module read while
 * no count of the last minutes is kept, and players per game from the bot's module read, read again
 * on `bot.presence.counted` at most every 30 s. Counts only, never who.
 */
import { tenantKey, withTenant } from "@lanstage/kit";
import { describe, expect, it } from "vitest";
import {
  keepVoice,
  playingMoved,
  playingView,
  readNowPlaying,
  readVoice,
  voiceOf,
  voiceView,
} from "../src/compose/bot-live.js";
import type { BotPlaying, BotVoice } from "../src/compose/sources.js";
import { noSources } from "../src/compose/sources.js";
import type { Sources } from "../src/compose/sources.js";
import { countsOf } from "../src/compose/stats.js";
import { MemoryKv } from "../src/kv.js";

const T0 = Date.parse("2026-03-14T18:00:00Z");
const MIN = 60_000;
const clock = { now: T0 };
const room = (name: string, n: number) => ({ channel_id: `c_${name}`, name, member_count: n });

function reading(answers: { playing?: BotPlaying | null; voice?: BotVoice | null }) {
  const reads = { playing: 0, voice: 0 };
  const sources: Sources = {
    ...noSources,
    botPlaying: () => {
      reads.playing += 1;
      return Promise.resolve(answers.playing ?? null);
    },
    botVoice: () => {
      reads.voice += 1;
      return Promise.resolve(answers.voice ?? null);
    },
  };
  return { sources, reads };
}

const inTenant = <T>(fn: () => Promise<T>) => withTenant("alpha", fn);

describe("voice rooms", () => {
  it("keeps 25 minutes of counts and moves the rooms the same way (#1030)", async () => {
    const kv = new MemoryKv(() => clock.now);
    const rooms = (i: number) => i <= 10 ? [room("Lobby", 9), room("Squad", 3)] : [room("Lobby", 4), room("Squad", 11), room("Duo", 2)]; // prettier-ignore
    for (let i = 0; i <= 20; i += 1) {
      clock.now = T0 - (20 - i) * MIN;
      await keepVoice(kv, "alpha", { at: clock.now, interval_seconds: 60, rooms: rooms(i) });
    }
    clock.now = T0;
    const { view } = await inTenant(() => readVoice(kv, noSources, "alpha", T0));
    expect(view?.rooms).toEqual([
      { name: "Squad", member_count: 11, move: "up", moved: 1 },
      { name: "Lobby", member_count: 4, move: "down", moved: 1 },
      { name: "Duo", member_count: 2, tag: "new" },
    ]);
    clock.now = T0 + 26 * MIN;
    await keepVoice(kv, "alpha", { at: clock.now, interval_seconds: 60, rooms: rooms(20) });
    const later = await inTenant(() => readVoice(kv, noSources, "alpha", clock.now));
    expect(later.view?.rooms).toEqual([{ name: "Squad", member_count: 11 }, { name: "Lobby", member_count: 4 }, { name: "Duo", member_count: 2 }]); // prettier-ignore
  });

  it("keeps rooms that share a name apart by channel id, so steady counts read flat (#1030)", async () => {
    const kv = new MemoryKv(() => clock.now);
    const rooms = [
      { channel_id: "c1", name: "General", member_count: 8 },
      { channel_id: "c2", name: "Lobby", member_count: 5 },
      { channel_id: "c3", name: "General", member_count: 2 },
    ];
    for (let i = 0; i <= 20; i += 1) {
      clock.now = T0 - (20 - i) * MIN;
      await keepVoice(kv, "alpha", { at: clock.now, interval_seconds: 60, rooms });
    }
    clock.now = T0;
    const { view } = await inTenant(() => readVoice(kv, noSources, "alpha", T0));
    expect(view?.rooms).toEqual([
      { name: "General", member_count: 8, move: "flat" },
      { name: "Lobby", member_count: 5, move: "flat" },
      { name: "General", member_count: 2, move: "flat" },
    ]);
  });

  it("reads bot.voice.counted and refuses anything else", () => {
    const data = {
      counted_at: "2026-03-14T18:00:00Z",
      interval_seconds: 60,
      rooms: [room("Lobby", 14)],
    };
    expect(voiceOf(data)).toEqual({
      at: T0,
      interval_seconds: 60,
      rooms: [room("Lobby", 14)],
    });
    expect(voiceOf({ ...data, rooms: [{ name: "Lobby", member_count: -1 }] })).toBeNull();
    expect(voiceOf({ ...data, counted_at: "soon" })).toBeNull();
  });

  it("shows at most six rooms, busiest first, by name and count only", () => {
    const rooms = ["A", "B", "C", "D", "E", "F", "G"].map((n, i) => room(n, i + 1));
    expect(voiceView(rooms)).toEqual({
      rooms: [
        { name: "G", member_count: 7 },
        { name: "F", member_count: 6 },
        { name: "E", member_count: 5 },
        { name: "D", member_count: 4 },
        { name: "C", member_count: 3 },
        { name: "B", member_count: 2 },
      ],
    });
    expect(voiceView([])).toBeNull();
  });

  it("draws the kept count for 15 minutes (#1493), then reads the bot as a module", async () => {
    const kv = new MemoryKv(() => clock.now);
    const voice = { available: true, as_of: "", channels: [room("Lobby 2", 4)] };
    const { sources, reads } = reading({ voice });
    const counted = voiceOf({
      counted_at: new Date(T0).toISOString(),
      interval_seconds: 60,
      rooms: [room("Lobby", 14), room("Match 3 · Team A", 5)],
    });
    if (counted === null) throw new Error("not a count");
    await keepVoice(kv, "alpha", counted);
    const live = await inTenant(() => readVoice(kv, sources, "alpha", T0 + MIN));
    expect(live.view).toEqual({
      rooms: [
        { name: "Lobby", member_count: 14 },
        { name: "Match 3 · Team A", member_count: 5 },
      ],
    });
    // Late numbers stay (fresh.ts dims them): the zone is built again once the count is no
    // longer drawn, so it falls back then.
    expect(live.changesAt).toBe(T0 + 15 * MIN + 1);
    const late = await inTenant(() => readVoice(kv, sources, "alpha", T0 + 15 * MIN));
    expect(late.view).toEqual(live.view);
    expect(reads.voice).toBe(0);
    const later = await inTenant(() => readVoice(kv, sources, "alpha", T0 + 16 * MIN));
    expect(later.view).toEqual({ rooms: [{ name: "Lobby 2", member_count: 4 }] });
    await inTenant(() => readVoice(kv, sources, "alpha", T0 + 16 * MIN + 20_000));
    expect(reads.voice).toBe(1);
    await inTenant(() => readVoice(kv, sources, "alpha", T0 + 16 * MIN + 31_000));
    expect(reads.voice).toBe(2);
  });

  it("is empty while the bot says it is not available, and keeps the last answer when a read fails", async () => {
    const kv = new MemoryKv(() => clock.now);
    const off = reading({ voice: { available: false, as_of: null, channels: [] } });
    expect((await inTenant(() => readVoice(kv, off.sources, "alpha", T0))).view).toBeNull();
    const kv2 = new MemoryKv(() => clock.now);
    const up = reading({ voice: { available: true, as_of: "", channels: [room("Lobby", 3)] } });
    await inTenant(() => readVoice(kv2, up.sources, "alpha", T0));
    const down = reading({ voice: null });
    const kept = await inTenant(() => readVoice(kv2, down.sources, "alpha", T0 + MIN));
    expect(kept.view).toEqual({ rooms: [{ name: "Lobby", member_count: 3 }] });
  });
});

const game = (game_id: string | null, name: string | null, player_count: number) => ({
  game_id,
  name,
  player_count,
});
/** A game Discord detected while the event has no catalogue (#916): keyed by its application id. */
const detected = (application_id: string, name: string, player_count: number) => ({
  game_id: null,
  application_id,
  name,
  player_count,
});

describe("now playing", () => {
  it("lists up to twelve busiest games, the player drawing those that fit, and adds up the rest", () => {
    const games = [
      game("g_1", "Demo Arena", 18),
      game(null, null, 7),
      game("g_2", "Space Racer", 9),
      game("g_3", "Block Builder", 6),
      game("g_4", "Demo Quest", 4),
    ];
    expect(playingView(games, [], T0)).toEqual({
      available: true,
      games: [
        { game_id: "g_1", name: "Demo Arena", players: 18 },
        { game_id: "g_2", name: "Space Racer", players: 9 },
        { game_id: "g_3", name: "Block Builder", players: 6 },
        { game_id: "g_4", name: "Demo Quest", players: 4 },
      ],
      others: { players: 7 },
    });
    const many = Array.from({ length: 14 }, (_, i) => game(`g_${String(i)}`, `Game ${String(i)}`, 20 - i)); // prettier-ignore
    const view = playingView(many, [], T0) as { games: { players: number }[]; others: unknown };
    expect(view.games).toHaveLength(12);
    // The two games past the twelfth: their players, and (#1088) how many they are, for the
    // folded row's "+N more games".
    expect(view.others).toEqual({ players: 7 + 8, game_count: 2 });
  });

  it("names a game's players as the bot does, at most five, and only a game it names (#1494)", () => {
    const nicks = ["Ash", "Juno", "Pike", "Rax", "Vega", "Wren"];
    const view = playingView([{ ...game("g_1", "Demo Quest", 6), names: nicks }, game("g_2", "Demo Kart", 2)], [], T0); // prettier-ignore
    expect(view?.games).toEqual([
      { game_id: "g_1", name: "Demo Quest", players: 6, names: nicks.slice(0, 5) },
      { game_id: "g_2", name: "Demo Kart", players: 2 },
    ]);
  });

  it("never names an activity: without the catalogue it is only the others", () => {
    expect(playingView([game(null, null, 5)], [], T0)).toEqual({
      available: true,
      games: [],
      others: { players: 5 },
    });
    expect(playingView([], [], T0)).toBeNull();
  });

  it("names the games Discord detected while the event has no catalogue, free text aside", () => {
    const games = [game(null, null, 7), detected("700", "Demo Arena", 5), detected("800", "Space Racer", 2)]; // prettier-ignore
    expect(playingView(games, [], T0)).toEqual({
      available: true,
      games: [
        { game_id: null, application_id: "700", name: "Demo Arena", players: 5 },
        { game_id: null, application_id: "800", name: "Space Racer", players: 2 },
      ],
      others: { players: 7 },
    });
  });

  it("gives a detected game the trend of its own application id", async () => {
    const kv = new MemoryKv(() => clock.now);
    let n = 10;
    const sources: Sources = {
      ...noSources,
      botPlaying: () =>
        Promise.resolve({ available: true, as_of: "", games: [detected("700", "Demo Arena", n), detected("800", "Space Racer", 9)] }), // prettier-ignore
    };
    let view: Record<string, unknown> | null = null;
    for (let i = 0; i <= 20; i += 1) {
      n = i < 10 ? 10 : 20;
      await playingMoved(kv, "alpha");
      view = (await inTenant(() => readNowPlaying(kv, sources, "alpha", T0 + i * MIN))).view;
    }
    expect(view?.games).toEqual([
      { game_id: null, application_id: "700", name: "Demo Arena", players: 20, trend: "up", move: "flat" }, // prettier-ignore
      { game_id: null, application_id: "800", name: "Space Racer", players: 9, trend: "flat", move: "flat" }, // prettier-ignore
    ]);
  });

  it("gives each game its trend once 20 minutes of counts are read", () => {
    const history = Array.from({ length: 21 }, (_, i) => ({
      at: T0 - (20 - i) * MIN,
      games: { g_1: i < 10 ? 10 : 20, g_2: 9 },
    }));
    const view = playingView(
      [game("g_1", "Demo Arena", 20), game("g_2", "Space Racer", 9)],
      history,
      T0,
    );
    expect(view?.games).toEqual([
      { game_id: "g_1", name: "Demo Arena", players: 20, trend: "up", move: "flat" },
      { game_id: "g_2", name: "Space Racer", players: 9, trend: "flat", move: "flat" },
    ]);
  });

  it("moves a game from 3rd to 1st over 20 minutes of counts up 2 (#1030)", () => {
    const history = Array.from({ length: 21 }, (_, i) => ({
      at: T0 - (20 - i) * MIN,
      games: i < 10 ? { g_1: 10, g_2: 8, g_3: 2 } : { g_1: 10, g_2: 8, g_3: 30 },
    }));
    const now = [game("g_3", "Block Builder", 30), game("g_1", "Demo Arena", 10), game("g_2", "Space Racer", 8), game("g_4", "Demo Quest", 1)]; // prettier-ignore
    const moves = (playingView(now, history, T0)?.games as Record<string, unknown>[]).map((g) => [g.game_id, g.move ?? g.tag, g.moved]); // prettier-ignore
    expect(moves).toEqual([["g_3", "up", 2], ["g_1", "down", 1], ["g_2", "down", 1], ["g_4", "new", undefined]]); // prettier-ignore
  });

  it("gives no move under 20 minutes of counts (#1030)", () => {
    const history = [{ at: T0 - 15 * MIN, games: { g_1: 1 } }];
    const view = playingView([game("g_1", "Demo Arena", 3)], history, T0);
    expect(view?.games).toEqual([{ game_id: "g_1", name: "Demo Arena", players: 3 }]);
  });

  it("reads the bot at most every 30 s, again after bot.presence.counted", async () => {
    const kv = new MemoryKv(() => clock.now);
    const { sources, reads } = reading({
      playing: { available: true, as_of: "", games: [game("g_1", "Demo Arena", 3)] },
    });
    const first = (await inTenant(() => readNowPlaying(kv, sources, "alpha", T0))).view;
    expect(first).toMatchObject({ games: [{ game_id: "g_1", players: 3 }] });
    await playingMoved(kv, "alpha");
    await inTenant(() => readNowPlaying(kv, sources, "alpha", T0 + 10_000));
    expect(reads.playing).toBe(1);
    await inTenant(() => readNowPlaying(kv, sources, "alpha", T0 + 31_000));
    expect(reads.playing).toBe(2);
    // No count came since: the kept answer holds until it is two minutes old.
    await inTenant(() => readNowPlaying(kv, sources, "alpha", T0 + 2 * MIN));
    expect(reads.playing).toBe(2);
    await inTenant(() => readNowPlaying(kv, sources, "alpha", T0 + 31_000 + 2 * MIN));
    expect(reads.playing).toBe(3);
  });

  it("is empty while the bot says it is not available", async () => {
    const kv = new MemoryKv(() => clock.now);
    const { sources } = reading({ playing: { available: false, as_of: null, games: [] } });
    expect((await inTenant(() => readNowPlaying(kv, sources, "alpha", T0))).view).toBeNull();
  });

  it("asks for its own rebuild: the re-read at two minutes, then the drop at five", async () => {
    const kv = new MemoryKv(() => clock.now);
    let up = true;
    const sources: Sources = {
      ...noSources,
      botPlaying: () =>
        Promise.resolve(
          up ? { available: true, as_of: "", games: [game("g_1", "Demo Arena", 3)] } : null,
        ),
    };
    const at = (ms: number) => inTenant(() => readNowPlaying(kv, sources, "alpha", ms));
    expect((await at(T0)).changesAt).toBe(T0 + 2 * MIN);
    up = false;
    // The bot stopped answering: the re-read finds nothing, the last answer still draws ...
    const reread = await at(T0 + 2 * MIN);
    expect(reread.view).not.toBeNull();
    expect(reread.changesAt).toBe(T0 + 4 * MIN);
    expect((await at(T0 + 4 * MIN)).changesAt).toBe(T0 + 5 * MIN + 1);
    // ... until five minutes after the last answer, when the box empties.
    const dropped = await at(T0 + 5 * MIN + 1);
    expect(dropped.view).toBeNull();
    expect(dropped.changesAt).toBeNull();
  });
});

describe("voice rooms fallback", () => {
  it("asks for a rebuild at the next re-read and at the drop of its answer", async () => {
    const kv = new MemoryKv(() => clock.now);
    const { sources } = reading({
      voice: { available: true, as_of: "", channels: [room("Lobby", 4)] },
    });
    const r = await inTenant(() => readVoice(kv, sources, "alpha", T0));
    expect(r.view).not.toBeNull();
    expect(r.changesAt).toBe(T0 + 30_000);
  });
});

describe("which counts a zone reads", () => {
  it("names the bot's counts each widget type reads", () => {
    expect(countsOf(new Set(["voice_rooms"]))).toEqual(["voice"]);
    expect(countsOf(new Set(["now_playing"]))).toEqual(["playing"]);
    expect(countsOf(new Set(["activity_graph"]))).toEqual(["presence", "messages"]);
    expect(countsOf(new Set(["stats"]))).toEqual(["presence", "checkins"]);
  });
});

describe("the bot's read limit", () => {
  // #1328: zones built at the same moment each passed the check before any wrote, and each read the
  // bot and added its own entry to the trend's history.
  it("reads the bot once for zones built at the same moment past the limit", async () => {
    const kv = new MemoryKv(() => T0);
    const { sources, reads } = reading({
      playing: { available: true, as_of: "", games: [game("g_1", "Demo Arena", 5)] },
    });
    await inTenant(() => readNowPlaying(kv, sources, "alpha", T0));
    const later = T0 + 2 * MIN;
    await inTenant(() =>
      Promise.all([1, 2, 3].map(() => readNowPlaying(kv, sources, "alpha", later))),
    );
    expect(reads.playing).toBe(2);
    const history = await inTenant(() => kv.live(tenantKey("screen", "playing", "counts"), later));
    expect(history).toHaveLength(2);
  });
});
