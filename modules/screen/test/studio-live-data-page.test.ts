/**
 * The Live data card on Screen studio's Live page (#1498): read from what Screen knows of each
 * feed (the bot's last counts, the run of show, the tournament's read, photos, playlists).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { keepBotCount } from "../src/compose/fresh.js";
import { keepPresence } from "../src/compose/stats.js";
import { DATABASE_URL, SESSIONS, call, harness } from "./helpers.js";
import type { Harness } from "./helpers.js";

describe.skipIf(!DATABASE_URL)("the Live data card", () => {
  let h: Harness;
  const page = (session: string, host = "alpha.test") =>
    call(h, "GET", "/admin/screen/live", { host, session });
  beforeAll(async () => {
    h = await harness();
    // The Discord page's right is the bot's, not Screen's: an organiser who holds it gets the button.
    SESSIONS.organiser = [...(SESSIONS.admin ?? []), "bot.connection.read"];
    await call(h, "GET", "/api/screen/zones", { session: "admin" });
    await call(h, "GET", "/api/screen/zones", { session: "admin", host: "eta.test" });
  });
  afterAll(async () => {
    await h.close();
  });

  it("says Discord is not connected while the bot says so and never counted", async () => {
    h.sources.playing = { available: false, as_of: null, games: [] };
    const res = await page("organiser");
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain('data-live="live-data"');
    expect(res.body).toContain('href="/admin/screen/static/studio-live.css"');
    expect(res.body).toContain("Discord is not connected");
    expect(res.body).toContain('href="/bot/"');
    expect((await page("admin")).body).not.toContain("Connect Discord");
    // Above the zones.
    expect(res.body.indexOf("Discord is not connected")).toBeLessThan(
      res.body.indexOf('data-src="/screen/zones/main"'),
    );
  });

  it("folds Discord into what works once it counts, and says the graph still collects", async () => {
    const now = h.clock.now;
    await keepBotCount(h.kv, "alpha", "presence", now - 10_000);
    await keepBotCount(h.kv, "alpha", "voice", now - 10_000);
    await keepPresence(h.kv, "alpha", { at: now - 10_000, interval_seconds: 60, members: 50, online: 214, in_voice: 9 }); // prettier-ignore
    const res = await page("admin");
    expect(res.body).not.toContain("Discord is not connected");
    expect(res.body).toContain("214 online");
    expect(res.body).toContain("The activity graph is still collecting");
  });

  it("offers the preview with sample data before the event, to who may preview a zone", async () => {
    const before = await page("admin", "eta.test");
    expect(before.body).toContain('href="/admin/screen/zones/main?sample=1"');
    expect(before.body).toContain("Preview with sample data");
    const live = await page("admin");
    expect(live.body).not.toContain("Preview with sample data");
    // The link opens the zone editor with its sample box ticked.
    const editor = await call(h, "GET", "/admin/screen/zones/main?sample=1", { host: "eta.test", session: "admin" }); // prettier-ignore
    expect(editor.body).toMatch(/data-preview-sample[^>]*checked/);
    const plain = await call(h, "GET", "/admin/screen/zones/main", { host: "eta.test", session: "admin" }); // prettier-ignore
    expect(plain.body).not.toMatch(/data-preview-sample[^>]*checked/);
  });
});
