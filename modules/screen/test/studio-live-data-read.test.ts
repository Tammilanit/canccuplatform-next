/**
 * The facts behind the Live data list (#1498, live-data-read.ts): a part that cannot be read is
 * named, never read as a fact, and the activity graph's hours come from the feeds that are on.
 */
import { describe, expect, it } from "vitest";
import { keepBotCount } from "../src/compose/fresh.js";
import { keepMessages } from "../src/compose/messages.js";
import { keepPresence } from "../src/compose/stats.js";
import type { Sources } from "../src/compose/sources.js";
import type { Db } from "../src/db.js";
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
const sources = { botPlaying: async () => Promise.resolve(null) } as unknown as Sources;
const read = (kv: Kv, flags: Record<string, boolean>) =>
  readLiveData({ db, kv, sources }, context("alpha", { flags }), [], null, NOW);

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
});
