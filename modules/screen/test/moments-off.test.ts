/**
 * Moments switched off for an event (`moments.enabled`; contracts/screen.md, Feature flags; #745):
 * the screens draw no Moments claim and play no Moments sound but the emergency's, and everything
 * comes back as it was once Moments is on again. Screen switched off keeps the emergency too.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { newId, withTenant } from "@lanstage/kit";
import type { Event } from "@lanstage/kit";
import { applyOverrideEvent } from "../src/compose/overrides.js";
import type { Override } from "../src/compose/claims.js";
import type { Play } from "../src/moments-sound.js";
import { switched } from "../src/switches.js";
import { DATABASE_URL, TENANTS, call, context, harness, pairDevice } from "./helpers.js";
import type { Harness } from "./helpers.js";

const STARTS = "2026-01-01T12:00:00Z";

const override = (id: string, over: Record<string, unknown> = {}): Record<string, unknown> => ({
  id,
  kind: "block",
  zones: ["main"],
  rank: 80,
  source: { module: "moments", event_id: null, ref: null },
  template: "announcement",
  content: { title: "Dinner is served", body: "Café", level: "info", starts_at: STARTS },
  regions: ["rail", "ticker"],
  ttl_seconds: 300,
  sound: null,
  steps: null,
  on_end: "resume",
  starts_at: STARTS,
  ends_at: null,
  ...over,
});
const EMERGENCY = {
  kind: "takeover",
  zones: [],
  rank: 100,
  template: "announcement",
  content: { title: "Please leave the hall", body: "Exits", level: "emergency", starts_at: STARTS },
  regions: ["full"],
  ttl_seconds: null,
};

describe("what of Moments a zone draws with Moments or Screen off", () => {
  const play = (cue: string): Play => ({
    id: `pl_${cue}`,
    cue,
    category: "urgent",
    url: null,
    voice_url: null,
    volume: 1,
    play_at: STARTS,
    catch_up_until: STARTS,
    interrupts: true,
  });
  const claim = (id: string, level: string) =>
    ({ id, template: "announcement", content: { level } }) as unknown as Override;
  const read = (cue: string) => ({
    claims: [claim("ov_info", "info"), claim("ov_sos", "emergency")],
    play: play(cue) as Play | null,
    prefetch: ["/files/story.mp4"],
    told: { scene: { key: "party" }, hype: { phase: "live" } } as never,
    ticker: { text: "Welcome", until: null, source: "admin" as const },
  });
  const ctx = (flags: Record<string, boolean>) => context("alpha", { flags });

  it("changes nothing with no flag saved, or both on", () => {
    for (const flags of [{}, { "moments.enabled": true, "screen.enabled": true }]) {
      const r = read("announce.attention");
      expect(switched(r, ctx(flags))).toEqual(r);
    }
  });

  it("keeps the emergency's claim and sound alone with Moments off", () => {
    const off = switched(read("emergency.start"), ctx({ "moments.enabled": false }));
    expect(off.claims.map((o) => o.id)).toEqual(["ov_sos"]);
    expect(off.play?.cue).toBe("emergency.start");
    expect([off.prefetch, off.told]).toEqual([["/files/story.mp4"], read("x").told]);
    expect(off.ticker.text).toBe("Welcome");
    expect(switched(read("announce.attention"), ctx({ "moments.enabled": false })).play).toBeNull();
  });

  it("keeps the emergency's all-clear and its sound with Moments or Screen off", () => {
    // Ending the emergency with "All clear" (contracts/moments.md, Emergency): an info card whose
    // origin is the emergency, its cue `announce.cleared`.
    const clear = { ...claim("ov_clear", "info"), origin: "emergency" } as Override;
    for (const flags of [{ "moments.enabled": false }, { "screen.enabled": false }]) {
      const r = { ...read("announce.cleared"), claims: [claim("ov_info", "info"), clear] };
      const off = switched(r, ctx(flags));
      expect(off.claims.map((o) => o.id)).toEqual(["ov_clear"]);
      expect(off.play?.cue).toBe("announce.cleared");
    }
  });

  it("keeps the emergency and drops the zone's own ticker with Screen off", () => {
    const off = switched(read("emergency.start"), ctx({ "screen.enabled": false }));
    expect(off.claims.map((o) => o.id)).toEqual(["ov_sos"]);
    expect(off.play?.cue).toBe("emergency.start");
    expect(off.ticker).toEqual({ text: null, until: null, source: null });
  });
});

describe.skipIf(!DATABASE_URL)("Moments switched off for the event, on the screens", () => {
  let h: Harness;
  let token = "";
  const moments = (on: boolean | undefined) => {
    TENANTS["alpha.test"] = context("alpha", {
      flags: on === undefined ? {} : { "moments.enabled": on },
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
  });
  afterAll(async () => {
    moments(undefined);
    await h.close();
  });
  beforeEach(async () => {
    moments(undefined);
    await withTenant("alpha", () => h.db.tenant((c) => c.query("DELETE FROM screen_claims")));
  });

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
  const claims = async () =>
    (await call(h, "GET", "/api/screen/device/state", { cookies: { lanstage_device: token } }))
      .json<{ regions: { id: string; claim: { override_id: string } | null }[] }>()
      .regions.flatMap((r) => (r.claim === null ? [] : [`${r.id}:${r.claim.override_id}`]));

  it("drops Moments' claims and brings them back once Moments is on again", async () => {
    await start(override("ov_dinner"));
    const food = { module: "pizza", event_id: null, ref: "po_1" };
    await start(override("ov_food", { source: food, regions: ["hero"], rank: 70 }));
    const on = await claims();
    expect(on).toEqual(expect.arrayContaining(["rail:ov_dinner", "hero:ov_food"]));
    moments(false);
    expect(await claims()).toEqual([]);
    moments(true);
    expect(await claims()).toEqual(on);
  });

  it("still draws the emergency on the screens with Moments off", async () => {
    await start(override("ov_dinner"));
    await start(override("ov_sos", EMERGENCY));
    moments(false);
    expect(await claims()).toEqual(["_full:ov_sos"]);
  });

  it("still draws the emergency's all-clear on the screens with Moments off", async () => {
    await start(override("ov_dinner"));
    const clear = { title: "All clear", body: "Go back in", level: "info", starts_at: STARTS };
    await start(override("ov_clear", { origin: "emergency", content: clear, rank: 90 }));
    moments(false);
    expect(await claims()).toEqual(["rail:ov_clear"]);
  });
});
