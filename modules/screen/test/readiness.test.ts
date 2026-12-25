/**
 * Admin's readiness read (contracts/screen.md, For admin; #1599): every zone of the event has a
 * paired screen that is online.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ServiceIdentity } from "@lanstage/kit";
import { zonesCheck } from "../src/readiness.js";
import { DATABASE_URL, SERVICE_KEY, call, harness, pairDevice } from "./helpers.js";
import type { Harness } from "./helpers.js";

interface Check {
  id: string;
  ready: boolean;
  text: string;
  why: string;
  severity: string;
  fix: { href: string; label: string; right: string };
}

describe("the zones check", () => {
  it("names no other places when the event's one place has its screen offline", () => {
    const check = zonesCheck([{ name: "Main", screens: ["d1"] }], new Set());
    expect(check).toMatchObject({
      ready: false,
      text: "Main has no screen online",
      why: "Nothing shows in the hall.",
    });
    expect(check.fix.label).toBe("Check the screens");
  });
});

describe.skipIf(!DATABASE_URL)("Screen's readiness for admin", () => {
  let h: Harness;
  const tokens: string[] = [];
  const read = async (tenant: string, module = "admin") =>
    h.app.inject({
      method: "GET",
      url: `/internal/screen/readiness?tenant_id=${tenant}`,
      headers: {
        host: "screen:8080",
        ...new ServiceIdentity({ module, key: SERVICE_KEY }).headers("screen"),
      },
    });
  const zones = async (tenant: string): Promise<Check> => {
    const res = await read(tenant);
    expect(res.statusCode, res.body).toBe(200);
    const { checks } = res.json<{ checks: Check[] }>();
    expect(checks.map((c) => c.id)).toEqual(["screen.zones"]);
    return checks[0] as Check;
  };
  const admin = (host: string) => ({ host, session: "admin" });
  const assign = (host: string, id: string, zone_key: string) =>
    call(h, "PUT", `/api/screen/devices/${id}/assignment`, { ...admin(host), body: { zone_key } });
  const beat = (token: string) =>
    call(h, "POST", "/api/screen/device/heartbeat", {
      cookies: { lanstage_device: token },
      body: { state_version: 0, bundle_version: "b1", theme_revision: 0 },
    });

  beforeAll(async () => {
    h = await harness();
  });
  afterAll(async () => {
    await h.close();
  });

  it("is missing with no screen paired, and names the place without one", async () => {
    const none = await zones("alpha");
    expect(none).toMatchObject({ ready: false, severity: "minor", text: "No screen is paired" });
    expect(none.fix).toEqual({
      href: "/admin/screen/devices",
      label: "Pair a screen",
      right: "screen.devices.pair",
    });
    await call(h, "GET", "/api/screen/zones", admin("alpha.test")); // seeds main
    for (const [key, name] of [
      ["stage", "Stage"],
      ["bar", "Bar"],
      ["cafe", "Café"],
    ])
      await call(h, "POST", "/api/screen/zones", { ...admin("alpha.test"), body: { key, name } });
    for (const key of ["main", "stage", "bar"]) {
      const d = await pairDevice(h, "alpha.test", `Screen ${key}`);
      const put = await assign("alpha.test", d.id, key);
      expect(put.statusCode, put.body).toBe(200);
      expect((await beat(d.token)).statusCode).toBe(200);
      tokens.push(d.token);
    }
    const cafe = await zones("alpha");
    expect(cafe).toMatchObject({
      ready: false,
      text: "Café has no screen",
      why: "The other three places have one.",
    });
  });

  it("names a place whose screens are all offline, and is ready once every place has one on", async () => {
    const d = await pairDevice(h, "alpha.test", "Café screen");
    expect((await assign("alpha.test", d.id, "cafe")).statusCode).toBe(200);
    h.clock.now += 3_600_000; // every screen's heartbeat is long past
    const offline = await zones("alpha");
    expect(offline).toMatchObject({ ready: false, text: "Four places have no screen online" });
    expect(offline.why).toBe("Bar, Café, Main and Stage.");
    expect(offline.fix.label).toBe("Check the screens");
    expect(offline.fix.right).toBe("screen.devices.read");
    for (const token of [...tokens, d.token]) expect((await beat(token)).statusCode).toBe(200);
    expect(await zones("alpha")).toMatchObject({ ready: true });
  });

  it("answers admin alone, and 404 for an event it does not know", async () => {
    const refused = await read("alpha", "moments");
    expect(refused.json<{ error: { code: string } }>().error.code).toBe("service_forbidden");
    expect((await read("zzz")).statusCode).toBe(404);
  });
});
