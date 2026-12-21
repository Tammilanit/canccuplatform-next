/**
 * The bot's live counts in scenarios (#1386): each finding of #1384 pinned by a named test, with a
 * fake clock, zones built at once and two containers' bot reads over one shared Valkey.
 */
import { tenantKey, withTenant } from "@lanstage/kit";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { keepVoice, playingView, readNowPlaying, readVoice } from "../src/compose/bot-live.js";
import { keptRead } from "../src/compose/kept-read.js";
import type { BotPlaying, BotVoice, Sources } from "../src/compose/sources.js";
import { noSources } from "../src/compose/sources.js";
import { MemoryKv } from "../src/kv.js";

const T0 = Date.parse("2026-03-14T18:00:00Z");
const MIN = 60_000;
const clock = { now: T0 };
const inTenant = <T>(fn: () => Promise<T>) => withTenant("alpha", fn);
const playingCounts = () => inTenant(() => Promise.resolve(tenantKey("screen", "playing", "counts"))); // prettier-ignore

const game = (game_id: string, player_count: number) => ({ game_id, name: `Game ${game_id}`, player_count }); // prettier-ignore
const room = (channel_id: string, name: string, member_count: number) => ({ channel_id, name, member_count }); // prettier-ignore
const playing = (games: BotPlaying["games"], extra: Partial<BotPlaying> = {}): BotPlaying => ({ available: true, as_of: "", games, ...extra }); // prettier-ignore

/** One container's bot client: each read waits until the test answers it. */
function container() {
  const pending: ((answer: BotPlaying | BotVoice | null) => void)[] = [];
  let reads = 0;
  const ask = <T>() =>
    new Promise<T | null>((resolve) => {
      reads += 1;
      pending.push(resolve as (a: unknown) => void);
    });
  const sources: Sources = { ...noSources, botPlaying: () => ask<BotPlaying>(), botVoice: () => ask<BotVoice>() }; // prettier-ignore
  return {
    sources,
    reads: () => reads,
    answer: (a: BotPlaying | BotVoice | null) => pending.shift()?.(a),
  };
}

/** Lets every waiting zone take its turn: microtasks and the waits' timers. */
const settle = () => vi.advanceTimersByTimeAsync(200);

beforeEach(() => {
  vi.useFakeTimers();
  clock.now = T0;
});
afterEach(() => {
  vi.useRealTimers();
});

describe("#857: the 30 s read limit is one atomic claim", () => {
  it("reads the bot once when two containers build their first zones at once", async () => {
    const kv = new MemoryKv(() => clock.now);
    const a = container();
    const b = container();
    const zones = Promise.all([
      inTenant(() => readNowPlaying(kv, a.sources, "alpha", T0)),
      inTenant(() => readNowPlaying(kv, b.sources, "alpha", T0)),
    ]);
    await settle();
    expect(a.reads() + b.reads()).toBe(1);
    (a.reads() === 1 ? a : b).answer(playing([game("g_1", 4)]));
    await settle();
    const views = await zones;
    // Both draw the one answer, and the trend's history has one entry for it.
    expect(views.map((v) => v.view)).toEqual([views[0].view, views[0].view]);
    expect(views[0].view).toMatchObject({ games: [{ game_id: "g_1", players: 4 }] });
    expect(await inTenant(async () => kv.live(await playingCounts(), T0))).toHaveLength(1);
  });
});

describe("#1369: a zone that loses the claim waits for the winner's answer", () => {
  it("draws the fresh answer and the winner's change time, not the kept one", async () => {
    const kv = new MemoryKv(() => clock.now);
    const a = container();
    const b = container();
    const first = inTenant(() => readNowPlaying(kv, a.sources, "alpha", T0));
    await settle();
    a.answer(playing([game("g_1", 4)]));
    await first;
    const later = T0 + 2 * MIN;
    clock.now = later;
    const zones = Promise.all([
      inTenant(() => readNowPlaying(kv, a.sources, "alpha", later)),
      inTenant(() => readNowPlaying(kv, b.sources, "alpha", later)),
    ]);
    await settle();
    expect(a.reads() + b.reads()).toBe(2);
    // The winner's read is slow; the loser waits for it rather than drawing the 2-minute-old one.
    await settle();
    (b.reads() === 1 ? b : a).answer(playing([game("g_1", 9)]));
    await settle();
    const [one, two] = await zones;
    expect(one.view).toMatchObject({ games: [{ players: 9 }] });
    expect(two.view).toEqual(one.view);
    expect(two.changesAt).toBe(later + 2 * MIN);
    expect(one.changesAt).toBe(later + 2 * MIN);
    expect(await inTenant(async () => kv.live(await playingCounts(), later))).toHaveLength(2);
  });

  it("lets a waiting zone read the bot itself when the winner's read throws", async () => {
    const kv = new MemoryKv(() => clock.now);
    const b = container();
    const broken: Sources = { ...noSources, botPlaying: () => Promise.reject(new Error("down")) };
    const zones = Promise.allSettled([
      inTenant(() => readNowPlaying(kv, broken, "alpha", T0)),
      inTenant(() => readNowPlaying(kv, b.sources, "alpha", T0)),
    ]);
    await settle();
    // The claim went with the throw: the other zone did not wait out its life.
    expect(b.reads()).toBe(1);
    b.answer(playing([game("g_1", 2)]));
    const [failed, read] = await zones;
    expect(failed.status).toBe("rejected");
    expect(read.status === "fulfilled" && read.value.view).toMatchObject({
      games: [{ players: 2 }],
    });
  });

  it("waits for the voice fallback's winner too", async () => {
    const kv = new MemoryKv(() => clock.now);
    const a = container();
    const b = container();
    const zones = Promise.all([
      inTenant(() => readVoice(kv, a.sources, "alpha", T0)),
      inTenant(() => readVoice(kv, b.sources, "alpha", T0)),
    ]);
    await settle();
    expect(a.reads() + b.reads()).toBe(1);
    (a.reads() === 1 ? a : b).answer({ available: true, as_of: "", channels: [room("c1", "Lobby", 3)] }); // prettier-ignore
    await settle();
    const [one, two] = await zones;
    expect(one.view).toEqual({ rooms: [{ name: "Lobby", member_count: 3 }] });
    expect(two).toEqual(one);
  });
});

describe("#1413: the claim's edges", () => {
  const playingRead = () => inTenant(() => Promise.resolve(tenantKey("screen", "playing", "read")));
  // The claim's life runs on the faked clock here.
  beforeEach(() => vi.setSystemTime(T0));
  const old = JSON.stringify({ answer: ["old"], read_at: T0 - 10 * MIN, answered_at: T0 - MIN });

  it("reads when the kept answer is dropped between its look and its claim", async () => {
    const kv = new MemoryKv(() => Date.now());
    await kv.set("k", old, 10 * MIN);
    // A games event (gamesMoved) drops the kept answer just as the zone claims the read.
    const claim = kv.setIfAbsent.bind(kv);
    kv.setIfAbsent = async (key, value, ttl) => {
      await kv.del("k");
      return claim(key, value, ttl);
    };
    const got = await keptRead(
      kv,
      "k",
      () => Promise.resolve(["new"]),
      () => true,
      T0,
    );
    expect(got.answer).toEqual(["new"]);
  });

  it("keeps waiting for the winner when the kept answer is dropped meanwhile", async () => {
    const kv = new MemoryKv(() => Date.now());
    await kv.set("k", old, 10 * MIN);
    await kv.setIfAbsent("k:claim", "winner", 5_000);
    let reads = 0;
    const waiting = keptRead(kv, "k", () => Promise.resolve(++reads && ["mine"]), () => true, T0); // prettier-ignore
    await settle();
    await kv.del("k");
    await settle();
    await kv.set("k", JSON.stringify({ answer: ["new"], read_at: T0, answered_at: T0 }), 10 * MIN);
    await kv.del("k:claim");
    await settle();
    expect((await waiting).answer).toEqual(["new"]);
    expect(reads).toBe(0);
  });

  it("ends a trickling read before its claim lapses, so a waiting zone never reads too", async () => {
    const kv = new MemoryKv(() => Date.now());
    const a = container();
    const b = container();
    const zones = Promise.all([
      inTenant(() => readNowPlaying(kv, a.sources, "alpha", T0)),
      inTenant(() => readNowPlaying(kv, b.sources, "alpha", T0)),
    ]);
    // The winner's bot never finishes its answer; the claim's 5 s pass.
    await vi.advanceTimersByTimeAsync(6_000);
    expect(a.reads() + b.reads()).toBe(1);
    const views = await zones;
    expect(views.map((v) => v.view)).toEqual([null, null]);
    expect(await inTenant(async () => kv.live(await playingCounts(), T0))).toHaveLength(0);
  });

  it("asks for a near rebuild when the wait runs out with nothing kept", async () => {
    const kv = new MemoryKv(() => Date.now());
    // A container took the first read's claim and died before it wrote.
    await kv.setIfAbsent(`${await playingRead()}:claim`, "dead", 5_000);
    const a = container();
    const b = container();
    const zones = Promise.all([
      inTenant(() => readNowPlaying(kv, a.sources, "alpha", T0)),
      inTenant(() => readNowPlaying(kv, b.sources, "alpha", T0)),
    ]);
    await vi.advanceTimersByTimeAsync(5_000);
    // One zone takes the lapsed claim and reads; the other has waited out the claim's life.
    expect(a.reads() + b.reads()).toBe(1);
    (a.reads() === 1 ? a : b).answer(playing([game("g_1", 3)]));
    await settle();
    const views = await zones;
    const gaveUp = views.find((v) => v.view === null);
    expect(views.filter((v) => v.view !== null)).toHaveLength(1);
    expect(gaveUp?.changesAt).toBeGreaterThan(T0);
    expect(gaveUp?.changesAt).toBeLessThanOrEqual(T0 + 10_000);
  });

  it("gives a zone that waited out the claim with an old answer a near rebuild, not 30 s", async () => {
    const kv = new MemoryKv(() => Date.now());
    const key = await playingRead();
    await kv.set(key, JSON.stringify({ answer: playing([game("g_1", 2)]), read_at: T0 - 3 * MIN, answered_at: T0 - 3 * MIN }), 10 * MIN); // prettier-ignore
    await kv.setIfAbsent(`${key}:claim`, "dead", 5_000);
    const a = container();
    const b = container();
    const zones = Promise.all([
      inTenant(() => readNowPlaying(kv, a.sources, "alpha", T0)),
      inTenant(() => readNowPlaying(kv, b.sources, "alpha", T0)),
    ]);
    await vi.advanceTimersByTimeAsync(5_000);
    (a.reads() === 1 ? a : b).answer(playing([game("g_1", 7)]));
    await settle();
    const views = await zones;
    const gaveUp = views.find((v) => (v.view as { games: { players: number }[] }).games[0]?.players === 2); // prettier-ignore
    expect(gaveUp?.changesAt).toBeLessThanOrEqual(T0 + 10_000);
  });
});

describe("#857: now_playing and the voice fallback ask for their own rebuild", () => {
  it("now_playing: the re-read at two minutes, then the drop five minutes after the last answer", async () => {
    const kv = new MemoryKv(() => clock.now);
    let up = true;
    const sources: Sources = { ...noSources, botPlaying: () => Promise.resolve(up ? playing([game("g_1", 3)]) : null) }; // prettier-ignore
    const at = (ms: number) => inTenant(() => readNowPlaying(kv, sources, "alpha", ms));
    expect((await at(T0)).changesAt).toBe(T0 + 2 * MIN);
    up = false;
    const reread = await at(T0 + 2 * MIN);
    expect(reread.view).not.toBeNull();
    expect(reread.changesAt).toBe(T0 + 4 * MIN);
    expect((await at(T0 + 4 * MIN)).changesAt).toBe(T0 + 5 * MIN + 1);
    const dropped = await at(T0 + 5 * MIN + 1);
    expect(dropped.view).toBeNull();
    expect(dropped.changesAt).toBeNull();
  });

  it("the voice fallback: a re-read every 30 s, then the drop five minutes after the last answer", async () => {
    const kv = new MemoryKv(() => clock.now);
    let up = true;
    const sources: Sources = { ...noSources, botVoice: () => Promise.resolve(up ? { available: true, as_of: "", channels: [room("c1", "Lobby", 4)] } : null) }; // prettier-ignore
    const at = (ms: number) => inTenant(() => readVoice(kv, sources, "alpha", ms));
    expect((await at(T0)).changesAt).toBe(T0 + 30_000);
    up = false;
    let t = T0 + 30_000;
    for (; t < T0 + 5 * MIN; t += 30_000) {
      const r = await at(t);
      expect(r.view).not.toBeNull();
      expect(r.changesAt).toBe(Math.min(t + 30_000, T0 + 5 * MIN + 1));
    }
    const dropped = await at(T0 + 5 * MIN + 1);
    expect(dropped.view).toBeNull();
    expect(dropped.changesAt).toBeNull();
  });
});

describe("#857: others.players counts people", () => {
  it("counts a person playing two unlisted games once, as the bot counts them", () => {
    const many = Array.from({ length: 14 }, (_, i) => game(`g_${String(i).padStart(2, "0")}`, 20 - i)); // prettier-ignore
    // The 13th and 14th games hold 8 and 7 players, 5 of them playing both: 10 people.
    const view = playingView(many, [], T0, 10);
    expect(view?.others).toEqual({ players: 10, game_count: 2 });
  });

  it("reads the bot's count of those people for the twelve games Screen lists", async () => {
    const kv = new MemoryKv(() => clock.now);
    const many = Array.from({ length: 13 }, (_, i) => game(`g_${String(i).padStart(2, "0")}`, 20 - i)); // prettier-ignore
    const sources: Sources = { ...noSources, botPlaying: () => Promise.resolve(playing(many, { others_players: 6 })) }; // prettier-ignore
    const { view } = await inTenant(() => readNowPlaying(kv, sources, "alpha", T0));
    expect(view?.others).toEqual({ players: 6, game_count: 1 });
  });
});

/** 21 minutes of counts, one a minute, from `counts(i)`. */
const minutes = <T>(counts: (i: number) => T) =>
  Array.from({ length: 21 }, (_, i) => ({ at: T0 - (20 - i) * MIN, ...counts(i) }));
const movesOf = (rows: unknown) =>
  (rows as Record<string, unknown>[]).map((r) => [r.game_id ?? r.name, r.move ?? r.tag, r.moved]);

describe("#1032: equal counts keep their order and show no move", () => {
  it("steady tied rooms read flat whichever order the bot sends them in", async () => {
    const kv = new MemoryKv(() => clock.now);
    for (let i = 0; i <= 20; i += 1) {
      const rooms = [room("c_b", "Match 3 · Team B", 5), room("c_a", "Match 3 · Team A", 5)];
      const at = T0 + i * MIN;
      await keepVoice(kv, "alpha", { at, interval_seconds: 60, rooms: i % 2 ? rooms : rooms.reverse() }); // prettier-ignore
    }
    const { view } = await inTenant(() => readVoice(kv, noSources, "alpha", T0 + 20 * MIN));
    expect(movesOf((view as { rooms: unknown }).rooms)).toEqual([
      ["Match 3 · Team A", "flat", undefined],
      ["Match 3 · Team B", "flat", undefined],
    ]);
  });

  it("rooms that come level keep the order they had: no made-up swap", async () => {
    const kv = new MemoryKv(() => clock.now);
    for (let i = 0; i <= 20; i += 1) {
      // "Team B" was ahead; now both hold 5. Its id sorts after A's, but it keeps its place.
      const rooms = i < 10 ? [room("c_b", "Team B", 7), room("c_a", "Team A", 3)] : [room("c_a", "Team A", 5), room("c_b", "Team B", 5)]; // prettier-ignore
      await keepVoice(kv, "alpha", { at: T0 + i * MIN, interval_seconds: 60, rooms });
    }
    const { view } = await inTenant(() => readVoice(kv, noSources, "alpha", T0 + 20 * MIN));
    expect(movesOf((view as { rooms: unknown }).rooms)).toEqual([
      ["Team B", "flat", undefined],
      ["Team A", "flat", undefined],
    ]);
  });

  it("games that come level keep the order they had: no made-up swap", () => {
    const history = minutes((i) => ({ games: i < 10 ? { g_b: 8, g_a: 2 } : { g_b: 5, g_a: 5 } }));
    const view = playingView([game("g_a", 5), game("g_b", 5)], history, T0);
    expect(movesOf(view?.games)).toEqual([
      ["g_b", "flat", undefined],
      ["g_a", "flat", undefined],
    ]);
  });
});

describe("#1032: rooms with the same name are kept apart by channel id", () => {
  it("two steady rooms called Lobby read flat, each with its own count", async () => {
    const kv = new MemoryKv(() => clock.now);
    for (let i = 0; i <= 20; i += 1) {
      const rooms = [room("c_1", "Lobby", 6), room("c_2", "Squad", 4), room("c_3", "Lobby", 2)];
      await keepVoice(kv, "alpha", { at: T0 + i * MIN, interval_seconds: 60, rooms });
    }
    const { view } = await inTenant(() => readVoice(kv, noSources, "alpha", T0 + 20 * MIN));
    expect((view as { rooms: unknown }).rooms).toEqual([
      { name: "Lobby", member_count: 6, move: "flat" },
      { name: "Squad", member_count: 4, move: "flat" },
      { name: "Lobby", member_count: 2, move: "flat" },
    ]);
  });
});
