/**
 * Screen switched off for an event (`screen.enabled`, contracts/screen.md, Feature flags; #745):
 * the Studio answers "not at this event", a paired screen stays paired and draws nothing but the
 * emergency, the tick leaves the event's playback alone, and its data stays, so switching it on
 * again finds everything as it was.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, onTestFinished } from "vitest";
import { newId, withTenant } from "@lanstage/kit";
import type { Event } from "@lanstage/kit";
import { readAssets } from "../src/assets/reader.js";
import { applyOverrideEvent } from "../src/compose/overrides.js";
import { tickRunner } from "../src/tick/run.js";
import { DATABASE_URL, SESSIONS, TENANTS, call, context, harness, pairDevice } from "./helpers.js";
import type { Harness } from "./helpers.js";
import { seedAssets } from "./seed.js";

const OFF_TITLE = "Screens are not at this event";
const STARTS = "2026-01-01T12:00:00Z";

interface State {
  zone: { key: string } | null;
  regions: { id: string; claim: { override_id: string } | null }[];
  ticker: { text: string | null };
}

const override = (id: string, level: string, origin?: string): Record<string, unknown> => ({
  id,
  ...(origin === undefined ? {} : { origin }),
  kind: "takeover",
  zones: [],
  rank: level === "emergency" ? 100 : 80,
  source: { module: "moments", event_id: null, ref: null },
  template: "announcement",
  content: { title: "Please leave the hall", body: "Exits", level, starts_at: STARTS },
  regions: ["full"],
  ttl_seconds: null,
  sound: null,
  steps: null,
  on_end: "resume",
  starts_at: STARTS,
  ends_at: null,
});

describe.skipIf(!DATABASE_URL)("Screen switched off for the event", () => {
  let h: Harness;
  let token = "";
  const flags = (on: boolean | undefined) => {
    TENANTS["alpha.test"] = context("alpha", {
      flags: on === undefined ? {} : { "screen.enabled": on },
    });
    h.tenants.handleEvent({ source: "tenants", tenant: "alpha" } as Event);
  };

  beforeAll(async () => {
    h = await harness();
    h.sources.event = { name: "Demo Event" };
    h.sources.agenda = { current: [], next: [] };
    const device = await pairDevice(h);
    token = device.token;
    await call(h, "GET", "/api/screen/zones", { session: "admin" });
    await call(h, "PUT", `/api/screen/devices/${device.id}/assignment`, {
      session: "admin",
      body: { zone_key: "main" },
    });
    await call(h, "PUT", "/api/screen/ticker", {
      session: "admin",
      body: { text: "Welcome", until: null },
    });
  });
  afterAll(async () => {
    flags(undefined);
    await h.close();
  });
  beforeEach(async () => {
    flags(undefined);
    await withTenant("alpha", () => h.db.tenant((c) => c.query("DELETE FROM screen_claims")));
  });

  const page = (url: string, session?: string) =>
    call(h, "GET", url, session === undefined ? {} : { session });
  const state = async () =>
    (
      await call(h, "GET", "/api/screen/device/state", { cookies: { lanstage_device: token } })
    ).json<State>();
  const start = (o: Record<string, unknown>) =>
    withTenant("alpha", () =>
      applyOverrideEvent(h.db, {
        id: newId(),
        type: "moments.override.started",
        version: 1,
        time: new Date(h.clock.now).toISOString(),
        source: "moments",
        tenant: "alpha",
        data: { actor_user_id: null, override: o },
      }),
    );

  it("answers every Studio page with not at this event, for organisers and guests", async () => {
    flags(false);
    for (const tab of ["", "live", "devices", "zones", "zones/main", "schedule", "content"]) {
      for (const session of ["admin", undefined]) {
        const r = await page(`/admin/screen/${tab}`, session);
        expect(r.statusCode, `${session ?? "guest"} ${tab}`).toBe(404);
        expect(r.body).toContain(OFF_TITLE);
      }
    }
    for (const tab of ["ticker", "pins"]) {
      expect((await page(`/admin/screen/${tab}`, "admin")).statusCode).toBe(404);
    }
    // The page's own look still loads, and another event's Studio is untouched.
    expect((await page("/admin/screen/static/studio.css")).statusCode).toBe(200);
    const beta = await call(h, "GET", "/admin/screen/zones", {
      host: "beta.test",
      session: "admin",
    });
    expect(beta.statusCode).toBe(200);
  });

  it("opens the Studio again once switched on, and a flag never saved is on", async () => {
    flags(false);
    expect((await page("/admin/screen/zones", "admin")).statusCode).toBe(404);
    flags(true);
    const on = await page("/admin/screen/zones", "admin");
    expect(on.statusCode).toBe(200);
    expect(on.body).not.toContain(OFF_TITLE);
    flags(undefined);
    expect((await page("/admin/screen/zones", "admin")).statusCode).toBe(200);
  });

  it("leaves a switched-off part out of the Studio's menu, and lists it again once on", async () => {
    // A crew member of both Screens and Food, so the menu has a Food page to leave out.
    SESSIONS.food = ["screen.devices.read", "pizza.order.manage"];
    onTestFinished(() => {
      delete SESSIONS.food;
    });
    const menu = async () => (await page("/admin/screen/zones", "food")).body;
    expect(await menu()).toContain('href="/pizza/crew"');
    TENANTS["alpha.test"] = context("alpha", { flags: { "pizza.enabled": false } });
    h.tenants.handleEvent({ source: "tenants", tenant: "alpha" } as Event);
    const off = await menu();
    expect(off).not.toContain('href="/pizza/crew"');
    expect(off).toContain('href="/admin/screen/"');
    flags(undefined);
    expect(await menu()).toContain('href="/pizza/crew"');
  });

  it("leaves Moments' tabs out of the Studio, and its home, while Moments is off", async () => {
    // Beside the Moments crew (`moments`), one whose only Studio tab would be Moments'.
    SESSIONS.momentsOnly = ["moments.read"];
    onTestFinished(() => {
      delete SESSIONS.momentsOnly;
    });
    const tabs = async () => (await page("/admin/screen/live", "moments")).body;
    const home = async (session: string) =>
      String((await page("/admin/screen/", session)).headers.location);
    expect(await tabs()).toContain('href="/moments/scenes"');
    expect(await home("momentsOnly")).toBe("/moments/");
    TENANTS["alpha.test"] = context("alpha", { flags: { "moments.enabled": false } });
    h.tenants.handleEvent({ source: "tenants", tenant: "alpha" } as Event);
    const off = await tabs();
    expect(off).not.toContain('href="/moments/"');
    expect(off).not.toContain('href="/moments/scenes"');
    expect(off).toContain('href="/admin/screen/devices"');
    expect(await home("momentsOnly")).not.toMatch(/^\/moments\//);
    flags(undefined);
    expect(await tabs()).toContain('href="/moments/scenes"');
  });

  it("keeps a paired screen paired, drawing nothing but the emergency, as before once on", async () => {
    const before = await state();
    expect(before.regions.length).toBeGreaterThan(0);
    expect(before.ticker.text).toBe("Welcome");
    flags(false);
    const off = await state();
    expect(off.zone?.key).toBe("main");
    expect(off.regions).toEqual([]);
    expect(off.ticker.text).toBeNull();
    await start(override("ov_info", "info"));
    expect((await state()).regions).toEqual([]);
    await start(override("ov_sos", "emergency"));
    const sos = await state();
    expect(sos.regions.map((r) => r.claim?.override_id)).toEqual(["ov_sos"]);
    // Ended with "All clear", the emergency's own info card follows it (contracts/moments.md).
    await withTenant("alpha", () => h.db.tenant((c) => c.query("DELETE FROM screen_claims")));
    await start(override("ov_clear", "info", "emergency"));
    expect((await state()).regions.map((r) => r.claim?.override_id)).toEqual(["ov_clear"]);
    flags(true);
    await withTenant("alpha", () => h.db.tenant((c) => c.query("DELETE FROM screen_claims")));
    const back = await state();
    expect(back.regions.map((r) => r.id)).toEqual(before.regions.map((r) => r.id));
    expect(back.ticker.text).toBe("Welcome");
  });

  it("stops the tick for the event and keeps its playback, which goes on once on", async () => {
    await seedAssets(h, { id: "as_1", kind: "image" });
    const made = await call(h, "POST", "/api/screen/playlists", {
      session: "admin",
      body: { name: "Day", type: "regular", items: [{ asset_id: "as_1", duration_seconds: 10 }] },
    });
    const playlist = made.json<{ id: string }>().id;
    await call(h, "POST", "/api/screen/schedules", {
      session: "admin",
      body: {
        zone_key: "main",
        playlist_id: playlist,
        priority: 1,
        days: [4],
        start_minute: 0,
        end_minute: 1440,
      },
    });
    const tick = tickRunner({
      db: h.db,
      kv: h.kv,
      bus: h.bus,
      audit: () => Promise.resolve(),
      settings: { ensure: () => Promise.resolve(), get: (_key, fallback) => fallback },
      assets: readAssets,
      tenantById: (id) =>
        Promise.resolve(Object.values(TENANTS).find((t) => t.tenant_id === id) ?? null),
      now: () => h.clock.now,
    });
    const playing = async () =>
      (await h.pool.query("SELECT state FROM screen_zone_playback WHERE tenant_id = 'alpha'")).rows
        .length;
    flags(false);
    await tick();
    expect(await playing()).toBe(0);
    flags(true);
    // Past the runner's one-minute hold of the event, so the tick reads the flag again.
    h.clock.now += 61_000;
    await tick();
    expect(await playing()).toBe(1);
  });
});
