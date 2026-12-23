/**
 * The Dashboard when the bot's counts stop (#1493, E1; contracts/screen.md, Widgets, Late
 * numbers): its boxes keep their values dimmed with "as of", then leave and the rest close up.
 */
import type { Event } from "@lanstage/kit";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { keepCount } from "../src/push/hub-events.js";
import { DATABASE_URL, call, harness } from "./helpers.js";
import type { Harness } from "./helpers.js";

interface Widget {
  widget: string;
  stale_after_seconds: number | null;
  view: Record<string, unknown>;
}
interface Region {
  id: string;
  widgets: Widget[];
}

const MIN = 60_000;

describe.skipIf(!DATABASE_URL)("the Dashboard when the bot goes quiet", () => {
  let h: Harness;
  let countedAt = 0;
  beforeAll(async () => {
    h = await harness();
    await call(h, "POST", "/api/screen/zones", {
      session: "admin",
      body: { key: "hall", name: "Hall", layout_id: "dashboard" },
    });
    countedAt = h.clock.now;
    const at = new Date(countedAt).toISOString();
    const counted = (type: string, data: Record<string, unknown>) =>
      keepCount(h.kv, "alpha", { id: type, source: "bot", type, tenant: "alpha", version: 1, data: { counted_at: at, interval_seconds: 60, ...data } } as unknown as Event); // prettier-ignore
    await counted("bot.presence.counted", { members: 300, online: 231, idle: 0, dnd: 0, in_voice: 64 }); // prettier-ignore
    await counted("bot.voice.counted", { rooms: [{ channel_id: "c1", name: "Lobby", member_count: 14 }] }); // prettier-ignore
    h.sources.gameHours = {
      since: null,
      window_hours: 96,
      games: [{ game_id: "g_1", name: "Demo Racer", player_hours: 41, previous_rank: null }],
      others_hours: 0,
    };
  });
  afterAll(async () => {
    await h.close();
  });

  const regions = async () =>
    (await call(h, "GET", "/api/screen/zones/hall/state", { session: "admin" })).json<{
      regions: Region[];
    }>().regions;
  const widget = (rs: Region[], type: string) =>
    rs.flatMap((r) => r.widgets).find((w) => w.widget === type);

  it("draws the bot's boxes live while it counts, dimmed past 2 minutes", async () => {
    h.clock.now = countedAt + MIN;
    const live = await regions();
    expect(widget(live, "stats")).toMatchObject({ stale_after_seconds: 120, view: { stale: false, online: 231 } }); // prettier-ignore
    expect(widget(live, "stats")?.view).not.toHaveProperty("as_of_text");
    expect(widget(live, "voice_rooms")?.view).toMatchObject({ stale: false, rooms: [{ name: "Lobby" }] }); // prettier-ignore
  });

  it("keeps the values, dimmed with the time of the last count, once 2 minutes pass", async () => {
    h.clock.now = countedAt + 3 * MIN;
    const late = await regions();
    for (const type of ["stats", "voice_rooms", "top_games"]) {
      const view = widget(late, type)?.view;
      expect(view).toMatchObject({ stale: true, empty: false, as_of: new Date(countedAt).toISOString() }); // prettier-ignore
      expect(String(view?.as_of_text)).toMatch(/^as of \d\d:\d\d$/);
    }
    expect(widget(late, "stats")?.view).toMatchObject({ online: 231, in_voice: 64 });
  });

  it("dates Voice rooms by the voice feed alone: still counted, it stays live", async () => {
    h.clock.now = countedAt + 3 * MIN;
    const at = new Date(countedAt + 2 * MIN).toISOString();
    await keepCount(h.kv, "alpha", { id: "v2", source: "bot", type: "bot.voice.counted", tenant: "alpha", version: 1, data: { counted_at: at, interval_seconds: 60, rooms: [{ channel_id: "c1", name: "Lobby", member_count: 15 }] } } as unknown as Event); // prettier-ignore
    const rs = await regions();
    expect(widget(rs, "voice_rooms")?.view).toMatchObject({ stale: false, rooms: [{ member_count: 15 }] }); // prettier-ignore
    expect(widget(rs, "voice_rooms")?.view).not.toHaveProperty("as_of_text");
    expect(widget(rs, "stats")?.view).toMatchObject({ stale: true, online: 231 });
  });

  it("closes the boxes up 15 minutes after the last count, never showing an error", async () => {
    h.clock.now = countedAt + 16 * MIN;
    const ids = (await regions()).map((r) => r.id);
    expect(ids).not.toContain("right_now");
    expect(ids).not.toContain("top_games");
  });
});
