/**
 * The feeds' lag noted by real zone builds (#1493, O4; contracts/screen.md, Health), and the
 * milestone that a late count never reaches (E1): the builds note the bot's and the games
 * module's lag for /health, and a count that is not news reaches no mark.
 */
import { MemoryStreamStore } from "@lanstage/kit/testing";
import { withTenant } from "@lanstage/kit";
import type { TenantContext } from "@lanstage/kit";
import { beforeEach, describe, expect, it } from "vitest";
import { screenHealth } from "../src/app.js";
import { contentFacts } from "../src/compose/content.js";
import type { ContentDeps } from "../src/compose/content.js";
import { FEEDS, feedLag } from "../src/compose/feed-lag.js";
import { keepBotCount } from "../src/compose/fresh.js";
import type { BotFeed } from "../src/compose/fresh.js";
import type { GameRead } from "../src/compose/hot-game.js";
import type { BotGameHours } from "../src/compose/sources.js";
import { keepPresence } from "../src/compose/stats.js";
import { noSources } from "../src/compose/sources.js";
import type { Sources } from "../src/compose/sources.js";
import { MemoryKv } from "../src/kv.js";
import { MemoryRenderQueue } from "../src/render/queue.js";

// Real time: the container's own lag, which /health reads, keeps the real clock.
const T0 = Date.now();
const MIN = 60_000;
const ctx = { tenant_id: "alpha", flags: {}, time_zone: "UTC" } as unknown as TenantContext;

/** /health's checks, read from the container's own lag, as main.ts builds it. */
async function health() {
  const kv = new MemoryKv();
  const h = screenHealth({ module: "screen", version: "dev", store: new MemoryStreamStore(), kv, query: () => Promise.resolve(), renderQueue: new MemoryRenderQueue() }); // prettier-ignore
  return (await h.run()).body.checks;
}

function world(sources: Partial<Sources> = {}) {
  const clock = { now: T0 };
  const kv = new MemoryKv(() => clock.now);
  const inserts: unknown[][] = [];
  const client = {
    query: (sql: string, params: unknown[]) => {
      if (sql.includes("INSERT")) inserts.push(params);
      return Promise.resolve({ rows: [] });
    },
  };
  const deps = {
    kv,
    sources: { ...noSources, ...sources },
    db: { tenant: (fn: (c: typeof client) => unknown) => fn(client) },
  } as unknown as ContentDeps;
  const build = (types: string[], tenant = "alpha", at = T0) => {
    clock.now = at;
    return withTenant(tenant, () => contentFacts(deps, { ...ctx, tenant_id: tenant }, "main", new Set(types), [], at, true)); // prettier-ignore
  };
  const counted = (feed: BotFeed, at: number, tenant = "alpha") =>
    withTenant(tenant, () => keepBotCount(kv, tenant, feed, at));
  const presence = (at: number, online: number) =>
    keepPresence(kv, "alpha", { at, interval_seconds: 60, members: 400, online, in_voice: 10 });
  return { kv, deps, build, counted, presence, inserts };
}

beforeEach(() => {
  // The container's own lag, which the builds note: each test starts with every feed on time.
  for (const feed of FEEDS) for (const t of ["alpha", "flip", "games"]) feedLag.note(feed, t, null);
});

describe("the bot's lag in /health, from the zone builds", () => {
  it("says late by 5 min after a build whose presence count is 5 minutes old", async () => {
    const w = world();
    await w.counted("presence", T0 - 5 * MIN);
    await w.counted("voice", T0);
    await w.build(["stats"]);
    expect((await health()).feed_bot).toEqual({ status: "ok", detail: "late at 1 event by 5 min" }); // prettier-ignore
  });

  it("never flips back to on time for a zone that draws only the feed on time, or none", async () => {
    const w = world();
    await w.counted("presence", T0 - 5 * MIN, "flip");
    await w.counted("voice", T0, "flip");
    await w.build(["stats"], "flip");
    await w.build(["voice_rooms"], "flip");
    await w.build(["clock"], "flip");
    expect((await health()).feed_bot).toEqual({ status: "ok", detail: "late at 1 event by 5 min" }); // prettier-ignore
    // Both feeds on time: on time at the event.
    await w.counted("presence", T0, "flip");
    await w.build(["clock"], "flip");
    expect((await health()).feed_bot).toEqual({ status: "ok" });
  });
});

describe("the games module's lag in /health, from the zone builds", () => {
  it("says late by 5 min after a build whose games read fails 5 minutes after its answer", async () => {
    const game: GameRead = { id: "g_1", name: "Starfall Rally", status: "active", cover_url: null };
    let up = true;
    const answer = <T>(v: T) => Promise.resolve(up ? v : null);
    const w = world({ gamesEntries: () => answer([game]), gamesSurges: () => answer([]) });
    await w.build(["hot_game"], "games", T0 - 5 * MIN);
    up = false;
    await w.build(["hot_game"], "games");
    expect((await health()).feed_games?.detail).toBe("late at 1 event by 5 min");
  });
});

describe("a milestone reached by the bot's counts", () => {
  it("is reached by a live count past a mark", async () => {
    const w = world();
    await w.counted("presence", T0);
    await w.presence(T0, 120);
    await w.build(["milestone"]);
    // The 10 in voice of the same count reach that milestone too (#1497).
    expect(w.inserts).toEqual([[["online", "online", "in_voice"], [50, 100, 10], [null, null, null], new Date(T0)]]); // prettier-ignore
  });

  it("is never reached by a late count past a mark", async () => {
    const w = world();
    await w.counted("presence", T0 - 5 * MIN);
    await w.presence(T0 - 5 * MIN, 120);
    await w.build(["milestone"]);
    expect(w.inserts).toEqual([]);
  });
});

describe("Top games while the bot's reads fail (#1493)", () => {
  const hours: BotGameHours = { since: null, window_hours: 96, others_hours: 0, games: [{ game_id: "g_1", name: "Demo Racer", player_hours: 41, previous_rank: 1 }] }; // prettier-ignore
  const world6 = () => {
    let up = true;
    const w = world({ botGameHours: () => Promise.resolve(up ? hours : null) });
    return { ...w, down: () => (up = false) };
  };

  it("keeps the last answer 15 minutes while the counts are late", async () => {
    const w = world6();
    await w.counted("presence", T0 - 6 * MIN);
    await w.build(["top_games"], "alpha", T0 - 6 * MIN);
    w.down();
    expect((await w.build(["top_games"])).facts.topGames).toMatchObject({ games: [{ name: "Demo Racer" }] }); // prettier-ignore
  });

  it("keeps it only 5 minutes while the counts are live, as before", async () => {
    const w = world6();
    await w.counted("presence", T0 - 6 * MIN);
    await w.build(["top_games"], "alpha", T0 - 6 * MIN);
    w.down();
    await w.counted("presence", T0);
    expect((await w.build(["top_games"])).facts.topGames).toBeNull();
  });
});
