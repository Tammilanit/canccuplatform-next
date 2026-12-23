/**
 * The Live data card on Screen studio's Live page (#1498): read from what Screen knows of each
 * feed (the bot's last counts, the run of show, the tournament's read, photos, playlists, and what
 * each zone's tick would play now).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Event } from "@lanstage/kit";
import { keepBotCount } from "../src/compose/fresh.js";
import { keepPresence } from "../src/compose/stats.js";
import { DATABASE_URL, SESSIONS, TENANTS, call, context, harness } from "./helpers.js";
import type { Harness } from "./helpers.js";
import { seedAssets } from "./seed.js";

describe.skipIf(!DATABASE_URL)("the Live data card", () => {
  let h: Harness;
  const page = (session: string, host = "alpha.test") =>
    call(h, "GET", "/admin/screen/live", { host, session });
  beforeAll(async () => {
    h = await harness();
    // The Discord page's right is the bot's, not Screen's: an organiser who holds it gets the button.
    SESSIONS.organiser = [...(SESSIONS.admin ?? []), "bot.connection.read"];
    SESSIONS.crewlead = [...(SESSIONS.admin ?? []), "agenda.crew.read"];
    await call(h, "GET", "/api/screen/zones", { session: "admin" });
    await call(h, "GET", "/api/screen/zones", { session: "admin", host: "eta.test" });
    await call(h, "GET", "/api/screen/zones", { session: "admin", host: "beta.test" });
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

  it("names a crew item of the run of show only to a holder of agenda.crew.read", async () => {
    // The internal read hands Screen every item, crew ones too (contracts/agenda.md, Reading).
    const at = (min: number) => new Date(h.clock.now + min * 60_000).toISOString();
    const item = {
      kind: "other",
      delay_minutes: 0,
      location: null,
      status: "scheduled",
      zone: null,
    };
    h.sources.agendaItems = [
      { ...item, id: "brief", title: "Crew briefing", starts_at: at(-10), ends_at: at(20), visibility: "crew" }, // prettier-ignore
      { ...item, id: "doors", title: "Doors open", starts_at: at(60), ends_at: at(90), visibility: "public" }, // prettier-ignore
    ];
    try {
      const crew = (await page("crew")).body;
      expect(crew).not.toContain("Crew briefing");
      expect(crew).toContain("next: Doors open");
      expect((await page("admin")).body).not.toContain("Crew briefing");
      expect((await page("crewlead")).body).toContain("now: Crew briefing");
    } finally {
      h.sources.agendaItems = null;
    }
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

  it("counts a playlist scheduled before any screen is paired as playing", async () => {
    // A draft event: no screen is paired, so no tick has ever played its zones.
    const as = (body: unknown) => ({ host: "eta.test", session: "admin", body });
    await seedAssets(h, { id: "as_eta", kind: "image", tenant: "eta" });
    const made = await call(h, "POST", "/api/screen/playlists", as({ name: "Weekend", type: "regular", items: [{ asset_id: "as_eta", duration_seconds: 10 }] })); // prettier-ignore
    const playlist_id = made.json<{ id: string }>().id;
    const idle = (await page("admin", "eta.test")).body;
    expect(idle).toContain("The slideshow has nothing to play");
    const window = { zone_key: "main", playlist_id, priority: 1, days: [1, 2, 3, 4, 5, 6, 7], start_minute: 0, end_minute: 1440 }; // prettier-ignore
    expect((await call(h, "POST", "/api/screen/schedules", as(window))).statusCode).toBe(201);
    const res = (await page("admin", "eta.test")).body;
    expect(res).not.toContain("The slideshow has nothing to play");
    expect(res).not.toContain("No playlist is scheduled on Main");
  });

  it("is past the setup checklist for an archived event, with no preview with sample data", async () => {
    const status = (s: "live" | "archived") => {
      TENANTS["beta.test"] = context("beta", { status: s });
      h.tenants.handleEvent({ source: "tenants", tenant: "beta" } as Event);
    };
    h.sources.playing = { available: false, as_of: null, games: [] };
    status("archived");
    try {
      const res = await page("admin", "beta.test");
      expect(res.statusCode).toBe(200);
      expect(res.body).toContain("Discord is not connected");
      expect(res.body).toMatch(/\d+ problems?</);
      expect(res.body).not.toContain("to fix");
      expect(res.body).not.toContain("Preview with sample data");
    } finally {
      status("live");
    }
  });
});
