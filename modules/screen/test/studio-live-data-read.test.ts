/**
 * The facts behind the Live data list (#1498, live-data-read.ts): a part that cannot be read is
 * named, never read as a fact, the activity graph's hours come from the feeds that are on and
 * from the bot's statistics reset, and only the feeds that are on tell a bot that never counted.
 */
import { describe, expect, it } from "vitest";
import { keepBotCount } from "../src/compose/fresh.js";
import { keepMessages } from "../src/compose/messages.js";
import { keepPresence } from "../src/compose/stats.js";
import type { BotGameHours, Sources } from "../src/compose/sources.js";
import type { Db } from "../src/db.js";
import type { Settings } from "../src/health.js";
import { MemoryKv } from "../src/kv.js";
import type { Kv } from "../src/kv.js";
import { readLiveData } from "../src/studio/live-data-read.js";
import { context } from "./tenants.js";

const NOW = Date.parse("2026-12-05T17:47:00Z");
const HOUR = 3_600_000;
const down = (): never => {
  throw new Error("down");
};
const db = { tenant: async () => Promise.resolve(down()) } as unknown as Db;
const settings: Settings = { ensure: () => Promise.resolve(), get: (_key, fallback) => fallback }; // prettier-ignore
let reset: BotGameHours | null = null;
let available: boolean | null = null;
const sources = {
  botPlaying: async () => Promise.resolve({ available, as_of: null, games: [] }),
  botGameHours: async () => Promise.resolve(reset),
} as unknown as Sources;
const read = (kv: Kv, flags: Record<string, boolean>) =>
  readLiveData({ db, kv, sources, settings }, context("alpha", { flags }), [], null, NOW);

describe("the Live data list's facts", () => {
  it("names the parts it could not read, and only those", async () => {
    const kv = new Proxy(new MemoryKv(() => NOW), { get: () => down }) as unknown as Kv;
    const f = await read(kv, {});
    expect([...f.unread].sort()).toEqual(["bot", "stored"]);
  });

  it("counts the graph's hours by presence while it is on, else by chat, else none", async () => {
    const kv = new MemoryKv(() => NOW);
    await keepBotCount(kv, "alpha", "voice", NOW - 5_000);
    // Only the voice feed is on: presence sends no count, and its hours are chat's.
    for (const h of [1, 2, 3, 4])
      await keepMessages(kv, "alpha", { at: Math.floor(NOW / HOUR) * HOUR - h * HOUR, messages: 40 }); // prettier-ignore
    expect((await read(kv, { "bot.presence": false })).bot.hours).toBe(4);
    expect((await read(kv, { "bot.presence": false, "bot.messages": false })).bot.hours).toBeNull(); // prettier-ignore
    await keepBotCount(kv, "alpha", "presence", NOW - 5_000);
    await keepPresence(kv, "alpha", { at: NOW - 5_000, interval_seconds: 60, members: 50, online: 20, in_voice: 3 }); // prettier-ignore
    const on = await read(kv, {});
    expect(on.bot.hours).toBe(1);
    expect(on.unread.has("bot")).toBe(false);
  });

  it("counts the graph's hours from the bot's statistics reset, as the screens do", async () => {
    // The crew tested the bot all afternoon: five hours of counts.
    const hour = Math.floor(NOW / HOUR) * HOUR;
    const tested = async () => {
      const kv = new MemoryKv(() => NOW);
      await keepBotCount(kv, "alpha", "presence", NOW - 5_000);
      for (const h of [0, 1, 2, 3, 4])
        await keepPresence(kv, "alpha", { at: hour - h * HOUR + 60_000, interval_seconds: 60, members: 50, online: 20, in_voice: 3 }); // prettier-ignore
      return kv;
    };
    expect((await read(await tested(), {})).bot.hours).toBe(5);
    // "Start the statistics from now" at the doors, this hour: only its own counts are left.
    reset = { since: new Date(hour).toISOString(), window_hours: 24, games: [], others_hours: 0 };
    try {
      expect((await read(await tested(), {})).bot.hours).toBe(1);
    } finally {
      reset = null;
    }
  });

  it("asks the bot about its server when the feeds that are on never counted", async () => {
    const kv = new MemoryKv(() => NOW);
    // Presence is off and sent a count long ago; voice is on and never counted.
    await keepBotCount(kv, "alpha", "presence", NOW - 20 * HOUR);
    available = false;
    try {
      const f = await read(kv, { "bot.presence": false });
      expect(f.bot.presence).not.toBeNull();
      expect(f.bot.voice).toBeNull();
      expect(f.bot.available).toBe(false);
      // Both on: the old presence count says the bot did count.
      expect((await read(kv, {})).bot.available).toBeNull();
    } finally {
      available = null;
    }
  });
});
