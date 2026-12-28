/**
 * The shape row (#1496, plan D3): only the live compose writes it, with a compare-and-set, so two
 * containers composing the same zone at once store one shape and one T; a zone made again under
 * its key starts over; each event sees only its own rows.
 */
import { withTenant } from "@lanstage/kit";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readShape, readShapes, writeShape } from "../src/compose/shape-store.js";
import type { ShapeRow } from "../src/compose/shape-step.js";
import { DATABASE_URL, harness } from "./helpers.js";
import type { Harness } from "./helpers.js";

const run = DATABASE_URL ? describe : describe.skip;
const T0 = Date.parse("2026-03-14T18:00:00Z");
const row = (o: Partial<ShapeRow> = {}): ShapeRow => ({ shape: "big", since: T0, wanted: "big", wanted_since: T0, photo_key: null, photo_at: null, pending: null, ...o }); // prettier-ignore

run("the shape row", () => {
  let h: Harness;
  beforeAll(async () => {
    h = await harness();
  });
  afterAll(async () => {
    await h.close();
  });
  const tx = <T>(
    tenant: string,
    f: (c: Parameters<Parameters<Harness["db"]["tenant"]>[0]>[0]) => Promise<T>,
  ) => withTenant(tenant, () => h.db.tenant(f));

  it("stores one row when two composes write the same old row at once", async () => {
    const pending = { shape: "six" as const, due_at: T0, at: { landscape: T0 + 9000, portrait: T0 + 9500 }, holds: { landscape: { voice: { widget: "voice_rooms", template: null, embed: null, view: "v", nth: 0 } }, portrait: {} } }; // prettier-ignore
    const wins = await Promise.all([
      tx("alpha", (c) => writeShape(c, "main", "e1", null, row())),
      tx("alpha", (c) =>
        writeShape(c, "main", "e1", null, row({ shape: "quiet", wanted: "quiet" })),
      ),
    ]);
    expect(wins.filter(Boolean)).toHaveLength(1);
    const stored = (await tx("alpha", (c) => readShape(c, "main", "e1"))) as ShapeRow;
    const next = { ...stored, pending };
    const again = await Promise.all([
      tx("alpha", (c) => writeShape(c, "main", "e1", stored, next)),
      tx("alpha", (c) => writeShape(c, "main", "e1", stored, { ...stored, wanted: "busy", wanted_since: T0 + 1 })), // prettier-ignore
    ]);
    expect(again.filter(Boolean)).toHaveLength(1);
    const read = await tx("alpha", (c) => readShape(c, "main", "e1"));
    expect(read).toEqual(again[0] ? next : { ...stored, wanted: "busy", wanted_since: T0 + 1 });
  });

  it("refuses a write over a row that moved on, and agrees with an unchanged one", async () => {
    const stored = (await tx("alpha", (c) => readShape(c, "main", "e1"))) as ShapeRow;
    expect(await tx("alpha", (c) => writeShape(c, "main", "e1", row({ since: 1 }), row({ shape: "busy" })))).toBe(false); // prettier-ignore
    expect(await tx("alpha", (c) => writeShape(c, "main", "e1", stored, stored))).toBe(true);
  });

  it("counts another epoch's row as none, and replaces it", async () => {
    expect(await tx("alpha", (c) => readShape(c, "main", "e2"))).toBeNull();
    expect(await tx("alpha", (c) => writeShape(c, "main", "e2", null, row({ shape: "quiet", wanted: "quiet" })))).toBe(true); // prettier-ignore
    expect((await tx("alpha", (c) => readShape(c, "main", "e2")))?.shape).toBe("quiet");
  });

  it("keeps each event's rows to itself", async () => {
    expect(await tx("beta", (c) => readShape(c, "main", "e2"))).toBeNull();
  });

  it("reads every zone's shape as its landscape layout's id, for the zones list", async () => {
    await tx("alpha", async (c) => {
      for (const [key, epoch, shape] of [
        ["big1", "e1", "big"],
        ["six1", "e1", "six"],
        ["busy1", "e1", "busy"],
        ["old1", "e1", "quiet"],
      ] as const) {
        await c.query(`INSERT INTO screen_zones (key, name, epoch) VALUES ($1, $1, $2)`, [key, key === "old1" ? "e9" : epoch]); // prettier-ignore
        await c.query(
          `INSERT INTO screen_zone_shapes (zone_key, epoch, shape, since, wanted, wanted_since)
           VALUES ($1, $2, $3, 0, $3, 0)`,
          [key, epoch, shape],
        );
      }
    });
    const shapes = await tx("alpha", (c) => readShapes(c));
    expect(Object.fromEntries(shapes)).toMatchObject({ big1: "pulse", six1: "dashboard", busy1: "busy" }); // prettier-ignore
    // A zone made again under its key has none.
    expect(shapes.has("old1")).toBe(false);
  });
});
