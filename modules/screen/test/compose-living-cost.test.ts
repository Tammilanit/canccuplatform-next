/**
 * What a living zone's compose costs beyond a held one's (#1496): Moments' latency check times
 * every moment through it. A shape that stays builds no third time, and the shape step neither
 * reads the row the zone's transaction read nor opens a transaction to write nothing.
 */
import { withTenant } from "@lanstage/kit";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { shapeFor } from "../src/compose/shape.js";
import type { ShapeInput } from "../src/compose/shape.js";
import { noSources } from "../src/compose/sources.js";
import { composeZone } from "../src/compose/state.js";
import type { ComposeDeps } from "../src/compose/state.js";
import { DATABASE_URL, call, context, harness } from "./helpers.js";
import type { Harness } from "./helpers.js";

const placed = vi.hoisted(() => ({ n: 0 }));
vi.mock("../src/compose/zone-claims.js", async (importOriginal) => {
  const m = await importOriginal<typeof import("../src/compose/zone-claims.js")>();
  return {
    ...m,
    placeZone: (...a: Parameters<typeof m.placeZone>) => {
      placed.n++;
      return m.placeZone(...a);
    },
  };
});

const T0 = Date.parse("2026-03-14T14:00:00Z");

describe.skipIf(!DATABASE_URL)("a living zone's compose cost", () => {
  let h: Harness;
  beforeAll(async () => {
    h = await harness();
    await call(h, "GET", "/api/screen/zones", { session: "admin" });
  });
  afterAll(async () => {
    await h.close();
  });
  const layout = (id: string) =>
    withTenant("alpha", () => h.db.tenant(async (c) => {
      await c.query(`UPDATE screen_zones SET layout_id = $1 WHERE key = 'main'`, [id]);
      await c.query(`DELETE FROM screen_zone_shapes`);
    })); // prettier-ignore
  beforeEach(async () => {
    await layout("living");
  });
  const deps = () =>
    ({
      db: h.db,
      kv: h.kv,
      sources: { ...noSources, agendaDay: () => Promise.resolve([]) },
      settings: { ensure: () => Promise.resolve(), get: (_k: string, f: unknown) => f },
      bundles: { current: "test", available: () => Promise.resolve(["test"]) },
      now: () => h.clock.now,
    }) as unknown as ComposeDeps;
  /** How many times one compose placed the zone's claims (both orientations each build). */
  const builds = async (at: number) => {
    h.clock.now = at;
    placed.n = 0;
    const z = await withTenant("alpha", () => composeZone(deps(), context("alpha"), "alpha.test", "main", undefined, true)); // prettier-ignore
    return { n: placed.n, layout: z?.views.landscape.layout.id };
  };

  it("builds a shape that stays as often as a held zone builds its layout", async () => {
    await builds(T0);
    const living = await builds(T0 + 1000);
    expect(living.layout).toBe("quiet");
    await layout("quiet");
    const held = await builds(T0 + 2000);
    expect(held.layout).toBe("quiet");
    expect(living.n).toBe(held.n);
  });

  it("opens no transaction for a shape it read with the zone and that changes nothing", async () => {
    const hero = { id: "hero", role: "hero", area: { column: 1, row: 2, columns: 8, rows: 10 }, layer: 0, rotation: "sequence", order: [0], cycle_started_at: new Date(T0).toISOString(), indicator: "line", idle: "logo", idle_view: null, widgets: [{ widget: "clock", view: { empty: false }, dwell_seconds: 45 }], claim: null }; // prettier-ignore
    const input: ShapeInput = {
      db: h.db, kv: h.kv, zoneKey: "main", epoch: "e1", writes: true, previewAt: false, nowMs: T0, minMs: 600_000,
      facts: { now: new Date(T0), timeZone: "UTC", origin: "https://alpha.test", agenda: null, venue: null, ticker: { text: null }, logoUrl: null, eventName: "" } as never,
      items: [], exclude: [], sceneQuiet: false, grow: true, hype: null,
      drawn: { landscape: [hero as never], portrait: [hero as never] },
      layoutOf: () => ({ id: "x", name: "x", aspect: "16:9", grid: { columns: 12, rows: 12 }, regions: [] }),
    }; // prettier-ignore
    const first = await withTenant("alpha", () => shapeFor(input));
    let opened = 0;
    const db = {
      tenant: (fn: never) => (opened++, h.db.tenant(fn)),
    } as unknown as ShapeInput["db"];
    const again = await withTenant("alpha", () => shapeFor({ ...input, db, stored: first.row, nowMs: T0 + 1000 })); // prettier-ignore
    expect(again.row).toEqual(first.row);
    expect(opened).toBe(0);
  });
});
