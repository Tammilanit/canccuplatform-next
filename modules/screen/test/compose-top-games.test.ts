/**
 * The `top_games` widget (contracts/screen.md, Widgets; docs/design/widgets.md; #917): the games
 * by player-hours over the event's window, as the bot's module read gives them, each with its bar
 * against the leader and its move against an hour ago; the reset (`since`) the bot answers with,
 * which the peaks and graphs follow too.
 */
import { withTenant } from "@lanstage/kit";
import type { TenantContext } from "@lanstage/kit";
import { contentFacts } from "../src/compose/content.js";
import type { ContentDeps } from "../src/compose/content.js";
import { describe, expect, it } from "vitest";
import {
  countedSince,
  countsFromMs,
  hoursPlayedOf,
  readGameHours,
  topGamesView,
} from "../src/compose/top-games.js";
import type { BotGameHours } from "../src/compose/sources.js";
import { noSources } from "../src/compose/sources.js";
import { MemoryKv } from "../src/kv.js";

const T0 = Date.parse("2026-03-14T18:00:00Z");

const game = (name: string, player_hours: number, previous_rank: number | null) => ({
  game_id: `g_${name}`,
  name,
  player_hours,
  previous_rank,
});
const answer = (games: BotGameHours["games"], others_hours = 0): BotGameHours => ({
  since: null,
  window_hours: 96,
  games,
  others_hours,
});

describe("the top games' view", () => {
  it("ranks the games with bars against the leader and their moves an hour on", () => {
    const view = topGamesView(
      answer(
        [
          game("Demo Game", 412.4, 1),
          game("Demo Racer", 236, 2),
          game("Demo Quest", 233, 2),
          game("Demo Arena", 121, 6),
          game("Demo Kart", 9.25, null),
        ],
        3.5,
      ),
    );
    expect(view).toEqual({
      window_hours: 96,
      games: [
        { game_id: "g_Demo Game", name: "Demo Game", rank: 1, hours: 412, level: 10, move: "flat" },
        {
          game_id: "g_Demo Racer",
          name: "Demo Racer",
          rank: 2,
          hours: 236,
          level: 6,
          move: "flat",
        },
        { game_id: "g_Demo Quest", name: "Demo Quest", rank: 3, hours: 233, level: 6, move: "down", moved: 1 }, // prettier-ignore
        // Two places up in an hour: rising (widgets.md).
        { game_id: "g_Demo Arena", name: "Demo Arena", rank: 4, hours: 121, level: 3, move: "up", moved: 2, tag: "rising" }, // prettier-ignore
        // A first entry has no move, and its bar never vanishes.
        { game_id: "g_Demo Kart", name: "Demo Kart", rank: 5, hours: 9.3, level: 1, tag: "new" },
      ],
      others: { hours: 3.5 },
    });
  });

  it("names a game Discord detected by its own name, keyed by its application", () => {
    const detected = { game_id: null, application_id: "900", name: "Rocket Game", player_hours: 2, previous_rank: 1 }; // prettier-ignore
    const view = topGamesView(answer([detected]));
    expect(view?.games).toEqual([
      { game_id: null, name: "Rocket Game", rank: 1, hours: 2, level: 10, move: "flat" },
    ]);
  });

  it("is only the others while nothing is named, and empty with nothing played", () => {
    expect(topGamesView(answer([], 2))).toEqual({
      window_hours: 96,
      games: [],
      others: { hours: 2 },
    });
    expect(topGamesView(answer([], 0))).toBeNull();
  });
});

describe("the bot's top games read", () => {
  const inTenant = <T>(fn: () => Promise<T>) => withTenant("alpha", fn);

  it("reads the bot at most once a minute and asks to be built again then", async () => {
    const kv = new MemoryKv();
    let reads = 0;
    const sources = {
      ...noSources,
      botGameHours: () => {
        reads += 1;
        return Promise.resolve(answer([game("Demo Game", 3, 1)]));
      },
    };
    const first = await inTenant(() => readGameHours(kv, sources, "alpha", T0));
    expect(first.answer?.games).toHaveLength(1);
    expect(first.changesAt).toBe(T0 + 60_000);
    await inTenant(() => readGameHours(kv, sources, "alpha", T0 + 59_000));
    expect(reads).toBe(1);
    await inTenant(() => readGameHours(kv, sources, "alpha", T0 + 60_000));
    expect(reads).toBe(2);
  });

  it("keeps the last answer while the bot does not answer, for five minutes", async () => {
    const kv = new MemoryKv();
    let up = true;
    const sources = {
      ...noSources,
      botGameHours: () => Promise.resolve(up ? answer([game("Demo Game", 3, 1)]) : null),
    };
    await inTenant(() => readGameHours(kv, sources, "alpha", T0));
    up = false;
    expect((await inTenant(() => readGameHours(kv, sources, "alpha", T0 + 61_000))).answer).not.toBeNull(); // prettier-ignore
    expect((await inTenant(() => readGameHours(kv, sources, "alpha", T0 + 302_000))).answer).toBeNull(); // prettier-ignore
  });

  it("keeps the last answer and reset over a window the event never set (#990)", async () => {
    const clock = { now: T0 };
    const kv = new MemoryKv(() => clock.now);
    const since = "2026-03-14T17:00:00Z";
    const good: BotGameHours = { ...answer([game("Demo Game", 3, 1)]), since, total_hours: 3 };
    // Admin did not answer the bot: its default window holds a trial the organiser reset away.
    const trial: BotGameHours = { window_hours: 96, window_defaulted: true, games: [game("Trial Game", 50, 1)], others_hours: 0 }; // prettier-ignore
    let reply = trial;
    const sources = { ...noSources, botGameHours: () => Promise.resolve(reply) };
    const read = (at: number) => {
      clock.now = at;
      return inTenant(() => readGameHours(kv, sources, "alpha", at));
    };
    // Nothing good heard yet: nothing drawn, every count.
    expect(await read(T0)).toMatchObject({ answer: null, fromMs: -Infinity });
    reply = good;
    expect((await read(T0 + 61_000)).answer).toEqual(good);
    reply = trial;
    const kept = await read(T0 + 122_000);
    expect(kept.answer).toEqual(good);
    expect(kept.fromMs).toBe(Date.parse(since));
    // As while the bot is silent: dropped after five minutes, the reset kept for the day.
    const later = await read(T0 + 61_000 + 302_000);
    expect(later).toMatchObject({ answer: null, fromMs: Date.parse(since) });
  });

  it("counts from the last reset it heard while the bot does not answer, past those five minutes (#960)", async () => {
    const clock = { now: T0 };
    const kv = new MemoryKv(() => clock.now);
    let reply: BotGameHours | null = { ...answer([]), since: "2026-03-14T17:00:00Z" };
    const sources = { ...noSources, botGameHours: () => Promise.resolve(reply) };
    const read = (at: number) => {
      clock.now = at;
      return inTenant(() => readGameHours(kv, sources, "alpha", at));
    };
    const since = Date.parse("2026-03-14T17:00:00Z");
    expect((await read(T0)).fromMs).toBe(since);
    reply = null;
    const silent = await read(T0 + 302_000);
    expect(silent.answer).toBeNull();
    expect(silent.fromMs).toBe(since);
    // No zone built for longer than the kept answer lives: the trial still stays out.
    expect((await read(T0 + 3_600_000)).fromMs).toBe(since);
    // The organiser cleared the reset: that is kept as well.
    reply = answer([]);
    expect((await read(T0 + 7_200_000)).fromMs).toBe(-Infinity);
    reply = null;
    expect((await read(T0 + 7_600_000)).fromMs).toBe(-Infinity);
    // A bot never heard: every count, as before.
    const other = await withTenant("beta", () =>
      readGameHours(kv, sources, "beta", T0 + 7_600_000),
    );
    expect(other.fromMs).toBe(-Infinity);
  });
});

describe("a bot that keeps no count yet", () => {
  // #1328: `counts_from: null` hid every count Screen heard until the next read, a minute on, also
  // the ones heard after that answer, which can only be the bot's new rows.
  it("counts what Screen hears after the answer, and nothing from before it", async () => {
    const clock = { now: T0 };
    const kv = new MemoryKv(() => clock.now);
    const sources = { ...noSources, botGameHours: () => Promise.resolve({ ...answer([]), counts_from: null }) }; // prettier-ignore
    const read = (at: number) => {
      clock.now = at;
      return withTenant("alpha", () => readGameHours(kv, sources, "alpha", at));
    };
    expect((await read(T0)).fromMs).toBe(T0);
    // Within the minute the answer is kept: still from that answer on.
    expect((await read(T0 + 30_000)).fromMs).toBe(T0);
    const counts = [{ at: T0 - 60_000 }, { at: T0 + 20_000 }];
    expect(countedSince(counts, (await read(T0 + 30_000)).fromMs)).toEqual([{ at: T0 + 20_000 }]);
  });
});

describe("the statistics' reset", () => {
  it("leaves out every count from before it", () => {
    const counts = [{ at: T0 - 120_000 }, { at: T0 - 60_000 }, { at: T0 }];
    expect(countedSince(counts, Date.parse("2026-03-14T17:59:00Z"))).toEqual(counts.slice(1));
    expect(countedSince(counts, -Infinity)).toBe(counts);
    expect(countedSince(counts, Infinity)).toEqual([]);
  });

  it("counts from the reset, or from the bot's oldest kept count when that is later (#918)", () => {
    const at = (iso: string) => Date.parse(iso);
    // The bot down, or a bot that says neither: every count kept, as before.
    expect(countsFromMs(null)).toBe(-Infinity);
    expect(countsFromMs(answer([]))).toBe(-Infinity);
    expect(countsFromMs({ ...answer([]), since: "soon" })).toBe(-Infinity);
    const since = "2026-03-14T17:00:00Z";
    expect(countsFromMs({ ...answer([]), since })).toBe(at(since));
    expect(countsFromMs({ ...answer([]), since, counts_from: "2026-03-14T12:00:00Z" })).toBe(at(since)); // prettier-ignore
    // The event's counts deleted by hand: what the screen heard before them goes too.
    const first = "2026-03-14T17:32:00Z";
    expect(countsFromMs({ ...answer([]), since, counts_from: first })).toBe(at(first));
    expect(countsFromMs({ ...answer([]), counts_from: null })).toBe(Infinity);
  });
});

describe("the bot's hours for the activity graphs (#987)", () => {
  const ctx = { tenant_id: "alpha", flags: {}, time_zone: "UTC" } as unknown as TenantContext;
  const hour = { hour: "2026-03-14T17:00:00Z", online: 9, in_voice: 2, messages: 4, player_hours: 2.5, top_game: "Demo Game" }; // prettier-ignore
  const deps = (reply: BotGameHours | null): ContentDeps =>
    ({ kv: new MemoryKv(() => T0), sources: { ...noSources, botGameHours: () => Promise.resolve(reply) } }) as unknown as ContentDeps; // prettier-ignore
  const read = (d: ContentDeps, used: string[]) =>
    withTenant("alpha", () => contentFacts(d, ctx, "main", new Set(used), [], T0, true));

  it("come with the top games' read to a zone that draws a graph, and a minute later again", async () => {
    const { facts, changesAt } = await read(deps({ ...answer([]), hours: [hour] }), ["activity_graph"]); // prettier-ignore
    expect(facts.activity).toEqual({ hours: [hour], window_hours: 96 });
    expect(changesAt).toBe(T0 + 60_000);
  });

  it("are none while the bot does not answer, and an older bot's answer has no hours", async () => {
    expect((await read(deps(null), ["activity_graph"])).facts.activity).toBeNull();
    expect((await read(deps(answer([])), ["activity_graph"])).facts.activity).toEqual({ hours: [], window_hours: 96 }); // prettier-ignore
    expect((await read(deps(answer([])), ["top_games"])).facts.activity).toBeUndefined();
  });

  it("put each game's peak players on the top games", () => {
    const view = topGamesView(answer([{ ...game("Demo Game", 12, 1), peak_players: 9 }, game("Demo Quest", 4, 2)])); // prettier-ignore
    const games = view?.games as Record<string, unknown>[];
    expect(games[0]?.peak_players).toBe(9);
    expect(games[0]?.peak_text).toBe("peak: 9 players");
    expect(games[1]).not.toHaveProperty("peak_players");
    expect(games[1]).not.toHaveProperty("peak_text");
    const one = topGamesView(answer([{ ...game("Demo Game", 12, 1), peak_players: 1 }]));
    expect((one?.games as Record<string, unknown>[])[0]?.peak_text).toBe("peak: 1 player");
  });
});

describe("a preview's graphs (#987)", () => {
  it("say they are collecting in a preview, which writes nothing, and never on a screen", async () => {
    const ctx = { tenant_id: "alpha", flags: {}, time_zone: "UTC" } as unknown as TenantContext;
    const deps = { kv: new MemoryKv(() => T0), sources: noSources } as unknown as ContentDeps;
    const read = (writes: boolean) =>
      withTenant("alpha", () => contentFacts(deps, ctx, "main", new Set(["activity_graph"]), [], T0, writes)); // prettier-ignore
    expect((await read(false)).facts.collecting).toBe(true);
    expect((await read(true)).facts.collecting).toBeUndefined();
  });
});

describe("the leader's cover and the hours played (L8 A, #1496)", () => {
  const ctx = { tenant_id: "alpha", flags: {}, time_zone: "UTC" } as unknown as TenantContext;
  const cover = { url: "/files/games/g_Demo Game/cover.jpg", width: 1200, height: 600 };
  const entries = [
    { id: "g_Demo Game", name: "Demo Game", status: "active", cover_url: null, art: { icon: null, cover } },
  ]; // prettier-ignore
  const deps = (reply: BotGameHours): ContentDeps =>
    ({ kv: new MemoryKv(() => T0), sources: { ...noSources, botGameHours: () => Promise.resolve(reply), gamesEntries: () => Promise.resolve(entries) } }) as unknown as ContentDeps; // prettier-ignore
  const read = (d: ContentDeps, used: string[]) =>
    withTenant("alpha", () => contentFacts(d, ctx, "main", new Set(used), [], T0, true));
  const leaderOf = (facts: { topGames?: Record<string, unknown> | null }) =>
    (facts.topGames?.games as Record<string, unknown>[])[0];

  it("gives the leader its catalogue cover, which the card's ground shows", async () => {
    const { facts } = await read(deps(answer([game("Demo Game", 12, 1), game("Demo Quest", 4, 2)])), ["top_games"]); // prettier-ignore
    expect(leaderOf(facts)).toMatchObject({ cover_url: cover.url, cover_width: 1200 });
    expect((facts.topGames?.games as Record<string, unknown>[])[1]).not.toHaveProperty("cover_url");
  });

  it("gives a leader Discord detected (no game id) no cover", async () => {
    const detected = { ...game("Demo Game", 12, 1), game_id: null };
    const { facts } = await read(deps(answer([detected])), ["top_games"]);
    expect(leaderOf(facts)).not.toHaveProperty("cover_url");
  });

  it("adds up the hours played over the event's window, whole hours", () => {
    expect(hoursPlayedOf(answer([game("Demo Game", 12.4, 1), game("Demo Quest", 4.3, 2)], 2.6))).toEqual({ hours: 19, window_hours: 96 }); // prettier-ignore
    expect(hoursPlayedOf(answer([], 0))).toBeNull();
  });

  it("come to a zone that draws Today in numbers, and none while the bot does not answer", async () => {
    const { facts } = await read(deps(answer([game("Demo Game", 12.4, 1)], 0.2)), ["today_numbers"]); // prettier-ignore
    expect(facts.hoursPlayed).toEqual({ hours: 13, window_hours: 96 });
    const none = { kv: new MemoryKv(() => T0), sources: noSources } as unknown as ContentDeps;
    expect((await read(none, ["today_numbers"])).facts.hoursPlayed).toBeNull();
  });
});
