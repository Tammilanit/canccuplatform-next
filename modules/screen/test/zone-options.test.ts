// The zone's own options (contracts/screen.md, Zones and assignments): the hero's trade and growth
// (#404), and the ticker's pace and the smoothness (#922), kept, named in `changed` and checked.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DATABASE_URL, call, code, events, harness } from "./helpers.js";
import type { Harness } from "./helpers.js";

describe.skipIf(!DATABASE_URL)("a zone's options", () => {
  let h: Harness;
  beforeAll(async () => {
    h = await harness();
  });
  afterAll(async () => {
    await h.close();
  });

  const admin = () => ({ host: "alpha.test", session: "admin" });

  it("keeps `hero_region`, also an id no layout has, and `grow_for_showcase`", async () => {
    const zone = { key: "hall", name: "Hall", layout_id: "dashboard", hero_region: "online" };
    const added = await call(h, "POST", "/api/screen/zones", { ...admin(), body: zone });
    expect(added.json()).toMatchObject({ hero_region: "online", grow_for_showcase: true });
    const saved = await call(h, "PUT", "/api/screen/zones/hall", {
      ...admin(),
      body: { ...zone, hero_region: "gone", grow_for_showcase: false, revision: 1 },
    });
    expect(saved.json()).toMatchObject({ hero_region: "gone", grow_for_showcase: false });
    expect(events(h, "screen.zone.saved").at(-1)).toMatchObject({
      changed: ["hero_region", "grow_for_showcase"],
    });
    await call(h, "DELETE", "/api/screen/zones/hall", admin());
  });

  it("keeps `ticker_speed` and `smoothness`, and names them in `changed` (#922)", async () => {
    const zone = { key: "foyer", name: "Foyer", ticker_speed: "slow", smoothness: "quick" };
    const added = await call(h, "POST", "/api/screen/zones", { ...admin(), body: zone });
    expect(added.json()).toMatchObject({ ticker_speed: "slow", smoothness: "quick" });
    const saved = await call(h, "PUT", "/api/screen/zones/foyer", {
      ...admin(),
      body: { ...zone, ticker_speed: null, smoothness: "very_smooth", revision: 1 },
    });
    expect(saved.json()).toMatchObject({ ticker_speed: null, smoothness: "very_smooth" });
    expect(events(h, "screen.zone.saved").at(-1)).toMatchObject({
      changed: ["ticker_speed", "smoothness"],
    });
    // Left out, each takes its default: the event's pace, and `smooth`.
    const plain = await call(h, "PUT", "/api/screen/zones/foyer", {
      ...admin(),
      body: { key: "foyer", name: "Foyer", ticker_speed: "fast", revision: 2 },
    });
    expect(plain.json()).toMatchObject({ ticker_speed: "fast", smoothness: "smooth" });
    await call(h, "DELETE", "/api/screen/zones/foyer", admin());
  });

  it("keeps `show_names`, on unless the body switches it off (#1494)", async () => {
    const zone = { key: "lobby", name: "Lobby" };
    const added = await call(h, "POST", "/api/screen/zones", { ...admin(), body: zone });
    expect(added.json()).toMatchObject({ show_names: true });
    const saved = await call(h, "PUT", "/api/screen/zones/lobby", {
      ...admin(),
      body: { ...zone, show_names: false, revision: 1 },
    });
    expect(saved.json()).toMatchObject({ show_names: false });
    expect(events(h, "screen.zone.saved").at(-1)).toMatchObject({ changed: ["show_names"] });
    for (const bad of [null, "no", 0]) {
      const body = { ...zone, key: "ok", show_names: bad };
      const res = await call(h, "POST", "/api/screen/zones", { ...admin(), body });
      expect([res.statusCode, code(res)], JSON.stringify(body)).toEqual([400, "invalid_request"]);
    }
    await call(h, "DELETE", "/api/screen/zones/lobby", admin());
  });

  it("refuses a pace or a smoothness the contract does not name", async () => {
    for (const bad of [
      { ticker_speed: "warp" },
      { ticker_speed: 120 },
      { smoothness: "silky" },
      { smoothness: null },
    ]) {
      const body = { key: "ok", name: "x", ...bad };
      const res = await call(h, "POST", "/api/screen/zones", { ...admin(), body });
      expect([res.statusCode, code(res)], JSON.stringify(body)).toEqual([400, "invalid_request"]);
    }
  });
});
