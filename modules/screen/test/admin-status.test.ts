/**
 * Screen's status for admin's control center (contracts/screen.md, For admin; #744): how many
 * screens the event has paired and how many are online now, for the Screens tile.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ServiceIdentity } from "@lanstage/kit";
import { DATABASE_URL, SERVICE_KEY, call, harness, pairDevice } from "./helpers.js";
import type { Harness } from "./helpers.js";

describe.skipIf(!DATABASE_URL)("Screen's status for admin", () => {
  let h: Harness;
  const status = (tenant: string, module: string | null = "admin") =>
    h.app.inject({
      method: "GET",
      url: `/internal/screen/status?tenant_id=${tenant}`,
      headers: {
        host: "screen:8080",
        ...(module === null
          ? {}
          : new ServiceIdentity({ module, key: SERVICE_KEY }).headers("screen")),
      },
    });

  beforeAll(async () => {
    h = await harness();
  });
  afterAll(async () => {
    await h.close();
  });

  it("counts the paired screens and those online now", async () => {
    expect((await status("alpha")).json()).toEqual({ devices: 0, online: 0 });
    const left = await pairDevice(h);
    await pairDevice(h, "alpha.test", "Hall right");
    h.clock.now += 3_600_000; // long past any heartbeat of the pairing
    expect((await status("alpha")).json()).toEqual({ devices: 2, online: 0 });
    const beat = await call(h, "POST", "/api/screen/device/heartbeat", {
      cookies: { lanstage_device: left.token },
      body: { state_version: 0, bundle_version: "b1", theme_revision: 0 },
    });
    expect(beat.statusCode).toBe(200);
    expect((await status("alpha")).json()).toEqual({ devices: 2, online: 1 });
  });

  it("counts only the event's own screens, not another event's or a revoked one", async () => {
    await pairDevice(h, "beta.test", "Stage");
    const gone = await pairDevice(h, "beta.test", "Old stage");
    const revoke = await call(h, "POST", `/api/screen/devices/${gone.id}/revoke`, {
      host: "beta.test",
      session: "admin",
    });
    expect(revoke.statusCode).toBe(204);
    expect((await status("beta")).json()).toMatchObject({ devices: 1 });
    // alpha's two from the test above stay alpha's: beta's screens do not join them.
    expect((await status("alpha")).json()).toMatchObject({ devices: 2 });
  });

  it("answers only admin's service identity, and 404 for an event it does not know", async () => {
    const refused = await status("alpha", "moments");
    expect(refused.statusCode).toBe(403);
    expect(refused.json<{ error: { code: string } }>().error.code).toBe("service_forbidden");
    expect((await status("alpha", null)).statusCode).toBe(401);
    expect((await status("zzz")).statusCode).toBe(404);
  });
});
