/**
 * The demo feed's evening (#1493, O3; events/demo/live-feed.json, scripts/demo-feed.mjs) draws live
 * boxes on the screens without Discord: Right now with its arrow and peak, and the voice rooms.
 */
import { readFile } from "node:fs/promises";
import { withTenant } from "@lanstage/kit";
import type { Event } from "@lanstage/kit";
import { describe, expect, it } from "vitest";
import { readVoice } from "../src/compose/bot-live.js";
import { botLateOf, readBotCounted } from "../src/compose/fresh.js";
import { noSources } from "../src/compose/sources.js";
import { readStats } from "../src/compose/stats.js";
import { MemoryKv } from "../src/kv.js";
import { keepCount } from "../src/push/hub-events.js";

interface Minute {
  presence: Record<string, number>;
  voice: { channel_id: string; name: string; member_count: number }[];
}
const FEED = JSON.parse(
  await readFile(new URL("../../../events/demo/live-feed.json", import.meta.url), "utf8"),
) as { tenant: string; minutes: Minute[] };
const NOW = Date.parse("2026-12-22T19:40:00Z");

describe("the demo feed on the screens", () => {
  it("draws Right now and the voice rooms live after its evening is replayed", async () => {
    const kv = new MemoryKv(() => NOW);
    const last = FEED.minutes.length - 1;
    for (const [n, m] of FEED.minutes.entries()) {
      const counted_at = new Date(NOW - (last - n) * 60_000).toISOString();
      const send = (type: string, data: Record<string, unknown>) =>
        keepCount(kv, FEED.tenant, { id: `${type}-${String(n)}`, source: "bot", type, tenant: FEED.tenant, version: 1, data: { counted_at, interval_seconds: 60, ...data } } as unknown as Event); // prettier-ignore
      await send("bot.presence.counted", m.presence);
      await send("bot.voice.counted", { rooms: m.voice });
    }
    await withTenant(FEED.tenant, async () => {
      expect(botLateOf(await readBotCounted(kv, "presence"), NOW)).toBeUndefined();
      expect(botLateOf(await readBotCounted(kv, "voice"), NOW)).toBeUndefined();
      const stats = await readStats(kv, noSources, FEED.tenant, "Europe/Helsinki", NOW);
      const online = FEED.minutes[last]?.presence.online;
      expect(stats.view).toMatchObject({ online, online_trend: "up" });
      expect(stats.view?.online_peak).toBeDefined();
      const voice = await readVoice(kv, noSources, FEED.tenant, NOW);
      expect((voice.view?.rooms as unknown[]).length).toBeGreaterThan(1);
    });
  });
});
