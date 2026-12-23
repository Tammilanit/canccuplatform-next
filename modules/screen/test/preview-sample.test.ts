/**
 * "Preview with sample data" through the API (#1498, O3; contracts/screen.md, Zones and
 * assignments, Preview): Studio's zone preview with `sample=1` draws the bot's empty boxes filled
 * and marked; the zone's real screens, and a preview on a screen, never do.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DATABASE_URL, call, harness, pairDevice } from "./helpers.js";
import type { Harness } from "./helpers.js";

/** Every widget view of a state's regions that carries `sample`. */
const samples = (state: unknown): unknown[] =>
  JSON.stringify(state).match(/"sample":true/g) ?? [];

describe.skipIf(!DATABASE_URL)("a preview with sample data", () => {
  let h: Harness;
  const draft = {
    key: "main",
    name: "Main",
    layout_id: "pulse",
    regions: { rail: { widgets: [{ widget: "voice_rooms" }, { widget: "now_playing" }] } },
  };
  beforeAll(async () => {
    h = await harness();
    await call(h, "GET", "/api/screen/zones", { session: "admin" });
  });
  afterAll(async () => {
    await h.close();
  });

  it("fills the bot's boxes, each marked as a sample", async () => {
    const res = await call(h, "POST", "/api/screen/zones/main/preview?sample=1", {
      session: "admin",
      body: draft,
    });
    expect(res.statusCode).toBe(200);
    expect(samples(res.json()).length).toBeGreaterThanOrEqual(2);
    expect(JSON.stringify(res.json())).toContain("Demo Quest");
  });

  it("fills nothing without it", async () => {
    const res = await call(h, "POST", "/api/screen/zones/main/preview", {
      session: "admin",
      body: draft,
    });
    expect(res.statusCode).toBe(200);
    expect(samples(res.json())).toEqual([]);
  });

  it("never reaches a real screen, nor a preview on one", async () => {
    const zone = (await call(h, "GET", "/api/screen/zones/main", { session: "admin" })).json<
      Record<string, unknown>
    >();
    const body = { ...zone, layout_id: draft.layout_id, regions: draft.regions };
    const saved = await call(h, "PUT", "/api/screen/zones/main", { session: "admin", body });
    expect(saved.statusCode).toBe(200);
    const { id, token } = await pairDevice(h);
    const placed = await call(h, "PUT", `/api/screen/devices/${id}/assignment`, {
      session: "admin",
      body: { zone_key: "main" },
    });
    expect(placed.statusCode).toBe(200);
    const shown = await call(h, "PUT", `/api/screen/devices/${id}/preview?sample=1`, {
      session: "admin",
      body: { minutes: 2, zone: draft, sample: true },
    });
    expect([200, 400]).toContain(shown.statusCode);
    const live = await call(h, "GET", "/api/screen/device/state", {
      cookies: { lanstage_device: token },
    });
    expect(live.statusCode).toBe(200);
    expect(samples(live.json())).toEqual([]);
  });
});
