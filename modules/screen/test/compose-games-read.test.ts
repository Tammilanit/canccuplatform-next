/**
 * The games module's reads behind the hot game and Playing now's art (#1265): kept per event, read
 * at once after a surge or a game's change, and again after a counted minute at most every 30 s.
 */
import { withTenant } from "@lanstage/kit";
import type { TenantContext } from "@lanstage/kit";
import { describe, expect, it } from "vitest";
import { keepBotCount } from "../src/compose/fresh.js";
import { gamesMoved, gamesReads, readGames } from "../src/compose/games-read.js";
import type { GameRead, LiveSurge } from "../src/compose/hot-game.js";
import { contentFacts } from "../src/compose/content.js";
import type { ContentDeps } from "../src/compose/content.js";
import { noSources } from "../src/compose/sources.js";
import type { BotPlaying } from "../src/compose/sources.js";
import { viewOf } from "../src/compose/widgets.js";
import type { ZoneFacts } from "../src/compose/widgets.js";
import { MemoryKv } from "../src/kv.js";

const T0 = Date.parse("2026-12-11T21:00:00Z");
const game: GameRead = { id: "g_1", name: "Starfall Rally", status: "active", cover_url: null };
const surge: LiveSurge = { game, started_at: new Date(T0).toISOString(), players: 5, from: null, minutes: [] }; // prettier-ignore
const BOTH = { entries: true, surges: true };

function world() {
  const clock = { now: T0 };
  const kv = new MemoryKv(() => clock.now);
  const reads = { entries: 0, surges: 0 };
  const answers: { surges: LiveSurge[] | null } = { surges: [surge] };
  const sources = {
    gamesEntries: () => {
      reads.entries += 1;
      return Promise.resolve([game]);
    },
    gamesSurges: () => {
      reads.surges += 1;
      return Promise.resolve(answers.surges);
    },
  };
  const read = (at: number) => {
    clock.now = at;
    return withTenant("alpha", () => readGames(kv, sources, "alpha", at, BOTH));
  };
  return { kv, reads, answers, read };
}

describe("the games reads", () => {
  it("keeps both answers, reads the surges at once after a surge event", async () => {
    const w = world();
    const first = await w.read(T0);
    expect(first.entries?.get("g_1")).toEqual(game);
    expect(first.surges).toEqual([surge]);
    await w.read(T0 + 5_000);
    expect(w.reads).toEqual({ entries: 1, surges: 1 });
    expect(await gamesMoved(w.kv, "alpha", "games.surge.ended")).toBe(true);
    w.answers.surges = [];
    expect((await w.read(T0 + 6_000)).surges).toEqual([]);
    expect(w.reads).toEqual({ entries: 1, surges: 2 });
    // A game's change drops the surges too: an ignored game's surge must leave the hero at once.
    await gamesMoved(w.kv, "alpha", "games.game.ignored");
    await w.read(T0 + 7_000);
    expect(w.reads).toEqual({ entries: 2, surges: 3 });
  });

  it("reads the surges again after a counted minute, never sooner than 30 s", async () => {
    const w = world();
    await w.read(T0);
    await gamesMoved(w.kv, "alpha", "bot.presence.counted");
    await w.read(T0 + 10_000);
    expect(w.reads.surges).toBe(1);
    await w.read(T0 + 31_000);
    expect(w.reads.surges).toBe(2);
    // No minute since: the kept answer holds until it is two minutes old.
    await w.read(T0 + 90_000);
    expect(w.reads.surges).toBe(2);
    expect(await gamesMoved(w.kv, "alpha", "agenda.item.changed")).toBe(false);
  });

  // The bot counts the minute (bot.presence.counted) just before games stores it from
  // bot.activities.counted: a read in between answers the minute before (#1412).
  it("keeps a counted minute's mark until the surges read hold that minute", async () => {
    const w = world();
    const upTo = (at: number) => [{ ...surge, minutes: [{ at: new Date(at).toISOString(), players: 5 }] }]; // prettier-ignore
    w.answers.surges = upTo(T0 - 60_000);
    await w.read(T0);
    const counted = T0 + 30_000;
    await gamesMoved(w.kv, "alpha", "bot.presence.counted", { counted_at: new Date(counted).toISOString() }); // prettier-ignore
    const early = await w.read(T0 + 31_000);
    expect(w.reads.surges).toBe(2);
    // Not stored yet: read again at the first chance, 30 s on.
    expect(early.changesAt).toBe(T0 + 61_000);
    w.answers.surges = upTo(counted);
    expect((await w.read(T0 + 61_000)).surges).toEqual(upTo(counted));
    expect(w.reads.surges).toBe(3);
    // Caught up: the mark is gone, and the kept answer holds.
    await w.read(T0 + 92_000);
    expect(w.reads.surges).toBe(3);
  });

  // Waiting for games to store the minute is pointless when it cannot answer, or stores no more
  // minutes (switched off with a surge still open): each counted minute reads once, no more.
  it("stops waiting for a counted minute games does not answer or no longer stores", async () => {
    const upTo = (at: number) => [{ ...surge, minutes: [{ at: new Date(at).toISOString(), players: 5 }] }]; // prettier-ignore
    const counted = T0 + 30_000;
    const mark = (w: ReturnType<typeof world>) => gamesMoved(w.kv, "alpha", "bot.presence.counted", { counted_at: new Date(counted).toISOString() }); // prettier-ignore
    for (const answer of [null, upTo(counted - 10 * 60_000)]) {
      const w = world();
      w.answers.surges = upTo(T0 - 60_000);
      await w.read(T0);
      await mark(w);
      w.answers.surges = answer;
      const behind = await w.read(T0 + 31_000);
      expect(w.reads.surges).toBe(2);
      expect(behind.changesAt).not.toBe(T0 + 61_000);
      await w.read(T0 + 61_000);
      expect(w.reads.surges).toBe(2);
    }
  });

  it("keeps a newer minute's mark counted while a read clears the one before", async () => {
    const w = world();
    const upTo = (at: number) => [{ ...surge, minutes: [{ at: new Date(at).toISOString(), players: 5 }] }]; // prettier-ignore
    const first = T0 + 30_000;
    const next = T0 + 90_000;
    const counted = (at: number) => gamesMoved(w.kv, "alpha", "bot.presence.counted", { counted_at: new Date(at).toISOString() }); // prettier-ignore
    w.answers.surges = upTo(first);
    await counted(first);
    // The next minute is counted between the read's look at the mark and its clearing of it.
    const get = w.kv.get.bind(w.kv);
    let racing = false;
    w.kv.get = async (key) => {
      const value = await get(key);
      if (racing && key.endsWith("surges-stale")) {
        racing = false;
        await counted(next);
      }
      return value;
    };
    const sources = {
      gamesSurges: () => {
        racing = true;
        return Promise.resolve(w.answers.surges);
      },
    };
    const facts = await withTenant("alpha", () => readGames(w.kv, sources, "alpha", T0 + 31_000, BOTH)); // prettier-ignore
    expect(facts.surges).toEqual(upTo(first));
    // The newer minute's mark stays: the next build reads again rather than keep the minute before.
    expect(facts.changesAt).toBe(T0 + 61_000);
  });

  it("asks for a rebuild while a surge is drawn, none with nothing on", async () => {
    const w = world();
    expect((await w.read(T0)).changesAt).toBe(T0 + 120_000);
    w.answers.surges = [];
    await gamesMoved(w.kv, "alpha", "games.surge.ended");
    const quiet = await w.read(T0 + 1_000);
    // The entries' own re-read still comes.
    expect(quiet.changesAt).toBe(T0 + 120_000);
  });

  it("takes only well-formed answers", async () => {
    const bodies: Record<string, unknown> = {
      "/internal/games/catalogue?tenant_id=alpha": { games: [game, { id: 3 }] },
      "/internal/games/surges/live?tenant_id=alpha": { surges: "no" },
    };
    const reads = gamesReads((path) => Promise.resolve(bodies[path] ?? null));
    expect(await reads.gamesEntries("alpha")).toEqual([game]);
    expect(await reads.gamesSurges("alpha")).toBeNull();
  });

  it("drops a surge whose `from` is not null or a count with its time", async () => {
    const bad = [{ players: "3", at: "x" }, { players: 3 }, "3", 3, []].map((from) => ({ ...surge, from })); // prettier-ignore
    const good = { ...surge, from: { players: 3, at: "2026-12-11T20:40:00Z" } };
    const reads = gamesReads(() => Promise.resolve({ surges: [...bad, good, surge] }));
    expect(await reads.gamesSurges("alpha")).toEqual([good, surge]);
  });
});

// "An ignored game is in no box" (#1265): the bot still counts a game the crew ignored a moment
// ago, and the surges answer only active games; the zone's facts carry it nowhere.
describe("an ignored game", () => {
  const ctx = { tenant_id: "alpha", flags: {}, time_zone: "UTC" } as unknown as TenantContext;
  const ignored: GameRead = { id: "g_2", name: "Demo Ignored", status: "ignored", cover_url: null };
  const playing: BotPlaying = {
    available: true,
    as_of: new Date(T0).toISOString(),
    games: [
      { game_id: "g_2", name: "Demo Ignored", player_count: 12 },
      { game_id: "g_1", name: "Starfall Rally", player_count: 5 },
    ],
  };
  const deps = (surges: LiveSurge[]): ContentDeps =>
    ({
      kv: new MemoryKv(() => T0),
      sources: {
        ...noSources,
        botPlaying: () => Promise.resolve(playing),
        gamesEntries: () => Promise.resolve([game, ignored]),
        gamesSurges: () => Promise.resolve(surges),
      },
    }) as unknown as ContentDeps;
  const facts = (d: ContentDeps) =>
    withTenant("alpha", () => contentFacts(d, ctx, "main", new Set(["now_playing", "hot_game"]), [], T0, true)); // prettier-ignore

  it("is in no box: Playing now leaves it out and the hot game is another's", async () => {
    const { facts: f } = await facts(deps([surge]));
    const shown = JSON.stringify(f);
    expect(shown).not.toContain("g_2");
    expect(shown).not.toContain("Demo Ignored");
    expect((f.playing as { games: { game_id: string }[] }).games.map((g) => g.game_id)).toEqual(["g_1"]); // prettier-ignore
    expect(f.surges?.map((s) => s.game.id)).toEqual(["g_1"]);
  });

  it("leaves the hero at once when the crew ignores it during its surge", async () => {
    const entries = [game, { ...ignored, status: "active" }];
    const d = {
      kv: new MemoryKv(() => T0),
      sources: {
        ...noSources,
        botPlaying: () => Promise.resolve(playing),
        gamesEntries: () => Promise.resolve(entries),
        // The games module keeps the surge on after the ignore (no games.surge.ended).
        gamesSurges: () => Promise.resolve([surge, { ...surge, game: { ...ignored, status: "active" }, started_at: new Date(T0 + 60_000).toISOString() }]), // prettier-ignore
      },
    } as unknown as ContentDeps;
    expect((await facts(d)).facts.surges?.map((s) => s.game.id)).toEqual(["g_1", "g_2"]);
    entries[1] = ignored;
    await gamesMoved(d.kv, "alpha", "games.game.ignored");
    const { facts: f } = await facts(d);
    expect(JSON.stringify(f)).not.toContain("g_2");
    expect(f.surges?.map((s) => s.game.id)).toEqual(["g_1"]);
  });

  it("reads Playing now for a hot game alone, whose names are its row's", async () => {
    const d = deps([surge]);
    const { facts: f } = await withTenant("alpha", () => contentFacts(d, ctx, "main", new Set(["hot_game"]), [], T0, true)); // prettier-ignore
    expect((f.playing as { games: { game_id: string }[] }).games.map((g) => g.game_id)).toEqual(["g_1"]); // prettier-ignore
  });

  // A zone of the hot game alone draws no box the presence count dates, yet its names are Playing
  // now's, kept 15 minutes while presence is late (#1514): the zone knows it is late all the same.
  it("names nobody in a zone of the hot game alone while presence is late", async () => {
    const named = { ...playing, games: [{ game_id: "g_1", name: "Starfall Rally", player_count: 5, names: ["Demo Ada"] }] }; // prettier-ignore
    const d = { ...deps([surge]), sources: { ...deps([surge]).sources, botPlaying: () => Promise.resolve(named) } } as ContentDeps; // prettier-ignore
    const hot = async (countedAt: number) => {
      await withTenant("alpha", () => keepBotCount(d.kv, "alpha", "presence", countedAt));
      const { facts: f } = await withTenant("alpha", () => contentFacts(d, ctx, "main", new Set(["hot_game"]), [], T0, true)); // prettier-ignore
      return viewOf("hot_game", {}, { now: new Date(T0), timeZone: "UTC", origin: "https://demo.test", ...f } as unknown as ZoneFacts); // prettier-ignore
    };
    // Late first: a count is never moved back (fresh.ts, keepBotCount).
    const late = await hot(T0 - 5 * 60_000);
    expect(late).toMatchObject({ game: { id: "g_1" } });
    expect(late).not.toHaveProperty("names");
    expect(await hot(T0)).toMatchObject({ game: { id: "g_1" }, names: ["Demo Ada"] });
  });
});
