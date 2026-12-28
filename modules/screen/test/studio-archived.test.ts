/**
 * An archived event's Studio is read-only (docs/design/mockups.html, sheets 2 and 8; #439): the
 * pages still show what is there, every action that changes something is absent, not disabled,
 * and the shell's bar says why, once: the Studio adds no second note (#1699). The API refuses the
 * changes anyway (`event_archived`).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Event } from "@lanstage/kit";
import { DATABASE_URL, TENANTS, call, context, harness } from "./helpers.js";
import type { Harness } from "./helpers.js";

const WHY = "nothing in the Screen studio can be changed";

describe.skipIf(!DATABASE_URL)("an archived event's Studio", () => {
  let h: Harness;
  const status = (s: "live" | "archived") => {
    TENANTS["beta.test"] = context("beta", { status: s });
    h.tenants.handleEvent({ source: "tenants", tenant: "beta" } as Event);
  };
  beforeAll(async () => {
    h = await harness();
    // A zone made while the event ran, then the event archived.
    const body = { key: "hall", name: "Hall" };
    await call(h, "POST", "/api/screen/zones", { host: "beta.test", session: "admin", body });
    status("archived");
  });
  afterAll(async () => {
    status("live");
    await h.close();
  });

  const page = async (url: string, host = "beta.test") =>
    (await call(h, "GET", url, { host, session: "admin" })).body;

  it("adds no note of its own and offers no change on any tab", async () => {
    const live = await page("/admin/screen/live");
    const devices = await page("/admin/screen/devices");
    const zones = await page("/admin/screen/zones");
    const zone = await page("/admin/screen/zones/hall");
    const ticker = await page("/admin/screen/ticker");
    const content = await page("/admin/screen/content");
    for (const body of [live, devices, zones, zone, ticker, content]) {
      expect(body).not.toContain(WHY);
    }
    expect(live).not.toContain("#pair=");
    expect(devices).not.toContain('id="lanstage-studio-pair"');
    expect(zones).not.toContain("data-new-zone");
    expect(zones).toContain('href="/admin/screen/zones/hall"');
    expect(zone).not.toContain("data-save");
    expect(zone).not.toContain('data-call="DELETE"');
    expect(zone).toContain('src="/screen/zones/hall"');
    expect(ticker).not.toContain("data-ticker");
    expect(ticker).toContain('data-live="ticker-now"');
    expect(content).not.toContain('data-call="POST"');
  });

  it("offers no zone to add where none can be", async () => {
    // gamma.test is archived and never had a zone.
    const zones = await page("/admin/screen/zones", "gamma.test");
    const live = await page("/admin/screen/live", "gamma.test");
    for (const body of [zones, live]) expect(body).not.toMatch(/Add a zone|Add one in Zones/);
    expect(live).toContain("A zone is a group of screens that show the same thing.");
    expect(zones).toContain('<p class="lanstage-empty__title">No zones</p>');
    expect(zones).toContain("Only someone who may change zones can add one.");
  });

  it("changes nothing for a live event", async () => {
    const zones = await page("/admin/screen/zones", "alpha.test");
    expect(zones).not.toContain(WHY);
    expect(zones).toContain("data-new-zone");
  });
});
