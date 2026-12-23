/**
 * The living layout's zone rules (#1496, plan D5 and D7): zones saved before it change over when
 * read (Pulse and Dashboard without hand-set boxes play living, the rest stay held), reading
 * writes nothing, a living zone's `regions` never set a box by hand, and the hold swaps settings.
 */
import { withTenant } from "@lanstage/kit";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { changeOver } from "../src/zones-living.js";
import { DATABASE_URL, call, code, events, harness } from "./helpers.js";
import type { Harness } from "./helpers.js";

describe("the change-over of a zone saved before", () => {
  const old = (layout_id: string | null, regions = {}) => ({
    layout_id,
    regions,
    living_known: false,
  });
  it("reads Pulse, Dashboard and null without hand-set boxes as living", () => {
    for (const id of [null, "pulse", "dashboard"])
      expect(changeOver(old(id)).layout_id).toBe("living");
    expect(changeOver(old("pulse", { hero: { dwell_seconds: 30, idle: "next" } })).layout_id).toBe("living"); // prettier-ignore
  });

  it("keeps a zone with a box set by hand held, its boxes as they are", () => {
    const pinned = old(null, { rail: { pin: { widget: "leaderboard" } } });
    // `null` stays: it draws the 9:16 Pulse on a portrait screen, an explicit `pulse` with hand-set boxes its own grid.
    expect(changeOver(pinned)).toEqual(pinned);
    expect(changeOver(old("dashboard", { hero: { area: { column: 1, row: 2, columns: 6, rows: 5 } } })).layout_id).toBe("dashboard"); // prettier-ignore
    expect(changeOver(old("split")).layout_id).toBe("split");
  });

  it("leaves a zone saved since as it is", () => {
    expect(changeOver({ layout_id: "pulse", regions: {}, living_known: true }).layout_id).toBe("pulse"); // prettier-ignore
  });
});

describe.skipIf(!DATABASE_URL)("living zones through the routes", () => {
  let h: Harness;
  beforeAll(async () => {
    h = await harness();
  });
  afterAll(async () => {
    await h.close();
  });
  const zone = async () => (await call(h, "GET", "/api/screen/zones/main", { session: "admin" })).json<Record<string, unknown>>(); // prettier-ignore
  const raw = () => withTenant("alpha", () => h.db.tenant(async (c) => (await c.query(`SELECT layout_id, living_known, revision FROM screen_zones WHERE key = 'main'`)).rows[0])); // prettier-ignore
  beforeEach(async () => {
    await zone();
    await withTenant("alpha", () => h.db.tenant((c) => c.query(`UPDATE screen_zones SET layout_id = NULL, regions = '{}', regions_by_layout = '{}', living_known = false WHERE key = 'main'`))); // prettier-ignore
  });

  it("reads an old zone as living and writes nothing on the read", async () => {
    expect((await zone()).layout_id).toBe("living");
    expect(await raw()).toMatchObject({ layout_id: null, living_known: false });
  });

  it("refuses a living zone's box set by hand, naming the box", async () => {
    const z = await zone();
    const res = await call(h, "PUT", "/api/screen/zones/main", { session: "admin", body: { ...z, regions: { rail: { widgets: [{ widget: "clock" }] } } } }); // prettier-ignore
    expect(res.statusCode).toBe(400);
    expect(res.json<{ error: { message: string } }>().error.message).toContain("regions.rail");
  });

  it("holds a shape, keeping the living settings for the let-go, and lets go", async () => {
    const z = await zone();
    const living = { hero: { dwell_seconds: 30 } };
    const put = await call(h, "PUT", "/api/screen/zones/main", { session: "admin", body: { ...z, regions: living } }); // prettier-ignore
    expect(put.statusCode).toBe(200);
    expect(await raw()).toMatchObject({ layout_id: "living", living_known: true });
    const before = events(h, "screen.zone.saved").length;
    const held = await call(h, "PUT", "/api/screen/zones/main/hold", { session: "admin", body: { layout_id: "busy", revision: put.json<{ revision: number }>().revision } }); // prettier-ignore
    expect(held.json()).toMatchObject({
      layout_id: "busy",
      regions: {},
      regions_by_layout: { living },
    });
    expect(events(h, "screen.zone.saved").length).toBe(before + 1);
    expect(h.audits.at(-1)).toMatchObject({ action: "screen.zone.changed", changes: { layout_id: { from: "living", to: "busy" } } }); // prettier-ignore
    const stale = await call(h, "PUT", "/api/screen/zones/main/hold", { session: "admin", body: { layout_id: null, revision: 1 } }); // prettier-ignore
    expect(code(stale)).toBe("version_conflict");
    const back = await call(h, "PUT", "/api/screen/zones/main/hold", { session: "admin", body: { layout_id: null, revision: held.json<{ revision: number }>().revision } }); // prettier-ignore
    expect(back.json()).toMatchObject({
      layout_id: "living",
      regions: living,
      regions_by_layout: {},
    });
  });

  it("keeps no empty layout's settings, and never more layouts than a save takes", async () => {
    const hold = (layout_id: string | null, revision: number) => call(h, "PUT", "/api/screen/zones/main/hold", { session: "admin", body: { layout_id, revision } }); // prettier-ignore
    const z = await zone();
    const held = await hold("busy", z.revision as number);
    expect(held.json<{ regions_by_layout: unknown }>().regions_by_layout).toEqual({});
    const back = await hold(null, held.json<{ revision: number }>().revision);
    expect(back.json<{ regions_by_layout: unknown }>().regions_by_layout).toEqual({});
    // Sixteen other layouts' settings, the most a save takes, and living settings of its own.
    const full = Object.fromEntries(Array.from({ length: 16 }, (_, i) => [`layout_${String(i)}`, { hero: { dwell_seconds: 30 } }])); // prettier-ignore
    const put = await call(h, "PUT", "/api/screen/zones/main", { session: "admin", body: { ...(await zone()), regions: { hero: { idle: "blank" } }, regions_by_layout: full } }); // prettier-ignore
    expect(put.statusCode).toBe(200);
    const over = await hold("busy", put.json<{ revision: number }>().revision);
    expect(code(over)).toBe("invalid_request");
    expect(over.json<{ error: { message: string } }>().error.message).toContain("16");
    const still = await zone();
    expect(still).toMatchObject({ layout_id: "living", revision: put.json<{ revision: number }>().revision }); // prettier-ignore
    const saved = await call(h, "PUT", "/api/screen/zones/main", { session: "admin", body: still });
    expect(saved.statusCode).toBe(200);
    // A layout whose settings come back from `regions_by_layout` frees its place: that hold fits.
    expect((await hold("layout_3", saved.json<{ revision: number }>().revision)).statusCode).toBe(200); // prettier-ignore
  });

  it("forgets the zone's stored shape when it holds and when it lets go", async () => {
    const z = await zone();
    const shapes = () => withTenant("alpha", () => h.db.tenant(async (c) => (await c.query(`SELECT shape FROM screen_zone_shapes`)).rows)); // prettier-ignore
    const store = () => withTenant("alpha", () => h.db.tenant((c) => c.query(
      `INSERT INTO screen_zone_shapes (zone_key, epoch, shape, since, wanted, wanted_since)
       SELECT key, epoch, 'quiet', 0, 'quiet', 0 FROM screen_zones WHERE key = 'main'
       ON CONFLICT (tenant_id, zone_key) DO UPDATE SET shape = 'quiet'`))); // prettier-ignore
    const put = await call(h, "PUT", "/api/screen/zones/main", { session: "admin", body: { ...z, regions: {} } }); // prettier-ignore
    await store();
    const held = await call(h, "PUT", "/api/screen/zones/main/hold", { session: "admin", body: { layout_id: "pulse", revision: put.json<{ revision: number }>().revision } }); // prettier-ignore
    expect(held.statusCode).toBe(200);
    expect(await shapes()).toEqual([]);
    await store();
    const back = await call(h, "PUT", "/api/screen/zones/main/hold", { session: "admin", body: { layout_id: null, revision: held.json<{ revision: number }>().revision } }); // prettier-ignore
    expect(back.statusCode).toBe(200);
    expect(await shapes()).toEqual([]);
  });

  it("draws a living zone's editor on Living, and offers the hold on Live", async () => {
    const editor = await call(h, "GET", "/admin/screen/zones/main", { session: "admin", host: "alpha.test" }); // prettier-ignore
    expect(editor.statusCode).toBe(200);
    expect(editor.body).toMatch(/data-layout-pick="living"[^>]*aria-current="true"/);
    expect(editor.body).not.toContain("This zone");
    const live = await call(h, "GET", "/admin/screen/live", { session: "admin", host: "alpha.test" }); // prettier-ignore
    expect(live.body).toContain('data-url="/api/screen/zones/main/hold"');
    expect(live.body).toContain("Hold on Six boxes");
    expect(live.body).not.toContain("Let go");
  });

  it("writes no shape row when the editor opens, and still shows the shape playing", async () => {
    const rows = () => withTenant("alpha", () => h.db.tenant(async (c) => (await c.query(`SELECT shape, since, wanted, wanted_since, pending FROM screen_zone_shapes`)).rows)); // prettier-ignore
    await withTenant("alpha", () => h.db.tenant((c) => c.query(`DELETE FROM screen_zone_shapes`)));
    const open = () => call(h, "GET", "/admin/screen/zones/main", { session: "admin", host: "alpha.test" }); // prettier-ignore
    const first = await open();
    expect(first.body).toMatch(/data-shape="[a-z_]+"/);
    expect(await rows()).toEqual([]);
    // A row long on Six boxes that wants Quiet: a live compose would plan the change.
    await withTenant("alpha", () => h.db.tenant((c) => c.query(`INSERT INTO screen_zone_shapes (zone_key, epoch, shape, since, wanted, wanted_since) SELECT key, epoch, 'six', 0, 'quiet', 0 FROM screen_zones WHERE key = 'main'`))); // prettier-ignore
    const before = await rows();
    expect((await open()).body).toContain('data-shape="dashboard"');
    expect(await rows()).toEqual(before);
  });

  it("keeps a zone sent without a layout whose box is set by hand on `null`, as the change-over reads one", async () => {
    const res = await call(h, "POST", "/api/screen/zones", { session: "admin", body: { key: "door", name: "Door", regions: { hero: { widgets: [{ widget: "checkin_qr" }] } } } }); // prettier-ignore
    expect(res.json()).toMatchObject({ layout_id: null, regions: { hero: { widgets: [{ widget: "checkin_qr" }] } } }); // prettier-ignore
  });

  it("lets go of a zone held on `null`, keeping its boxes under `pulse`", async () => {
    const hand = { hero: { widgets: [{ widget: "checkin_qr" }] } };
    const made = await call(h, "POST", "/api/screen/zones", { session: "admin", body: { key: "gate", name: "Gate", regions: hand } }); // prettier-ignore
    const back = await call(h, "PUT", "/api/screen/zones/gate/hold", { session: "admin", body: { layout_id: null, revision: made.json<{ revision: number }>().revision } }); // prettier-ignore
    expect(back.statusCode).toBe(200);
    expect(back.json()).toMatchObject({ layout_id: "living", regions: {}, regions_by_layout: { pulse: hand } }); // prettier-ignore
  });

  it("makes a new zone living", async () => {
    const res = await call(h, "POST", "/api/screen/zones", { session: "admin", body: { key: "hall", name: "Hall" } }); // prettier-ignore
    expect(res.json()).toMatchObject({ layout_id: "living" });
  });
});
