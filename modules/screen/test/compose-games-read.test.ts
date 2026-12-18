/**
 * The games module's reads behind the hot game and Playing now's art (#1265): kept per event, read
 * at once after a surge or a game's change, and again after a counted minute at most every 30 s.
 */
import { withTenant } from "@canccu/kit";
import { describe, expect, it } from "vitest";
import { gamesMoved, gamesReads, readGames } from "../src/compose/games-read.js";
import type { GameRead, LiveSurge } from "../src/compose/hot-game.js";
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
    await gamesMoved(w.kv, "alpha", "games.game.ignored");
    await w.read(T0 + 7_000);
    expect(w.reads).toEqual({ entries: 2, surges: 2 });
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
});
