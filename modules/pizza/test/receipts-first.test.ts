/**
 * A receipt's sender is checked before its photo is decoded (#1696): re-encoding a photo of up to
 * 30 MB and 200 megapixels is the slow part, so nobody without a session, the right or the order
 * gets the server to do it.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type pg from "pg";
import {
  DATABASE_URL,
  TRUNCATE,
  errorOf,
  freshDatabase,
  itemId,
  json,
  open,
  seedPizzerias,
  world,
} from "./helpers.js";
import type { World } from "./helpers.js";
import { png } from "./images.js";

const cleaned = vi.hoisted(() => ({ calls: 0 }));
vi.mock("../src/photos.js", async (original) => {
  const real = await original<typeof import("../src/photos.js")>();
  return {
    ...real,
    cleanPhoto: (...args: Parameters<typeof real.cleanPhoto>) => {
      cleaned.calls += 1;
      return real.cleanPhoto(...args);
    },
  };
});

let pool: pg.Pool;
let w: World;
let id: string;
let grill: string;

beforeAll(async () => {
  if (DATABASE_URL) pool = await freshDatabase();
});
afterAll(async () => {
  if (DATABASE_URL) await pool.end();
});
beforeEach(async () => {
  if (!DATABASE_URL) return;
  await pool.query(TRUNCATE);
  w = await world(pool);
  const seeded = await seedPizzerias(w);
  const pz = seeded.pz;
  grill = seeded.grill;
  id = json(await open(w, "pena", pz)).id as string;
  await w.call("anni", "POST", `/api/pizza/orders/${id}/items`, {
    kind: "menu",
    menu_item_id: await itemId(w, pz, "1"),
  });
  await w.call("pena", "POST", `/api/pizza/orders/${id}/place`, {});
  cleaned.calls = 0;
});

const upload = async (who: string | null, order = id, key?: string) =>
  w.call(who, "POST", `/api/pizza/orders/${order}/receipts`, undefined, {
    raw: await png(),
    contentType: "image/png",
    ...(key === undefined ? {} : { key }),
  });

describe.skipIf(!DATABASE_URL)("a receipt's sender, checked before the photo", () => {
  it("answers 401 without a session and never decodes the photo", async () => {
    const res = await upload(null);
    expect(res.statusCode).toBe(401);
    expect(cleaned.calls).toBe(0);
  });

  it("answers 403 without the right and never decodes the photo", async () => {
    for (const who of ["anni", "treasurer", "outsider"]) {
      const res = await upload(who);
      expect(res.statusCode).toBe(403);
    }
    expect(errorOf(await upload("anni")).code).toBe("not_holder");
    expect(cleaned.calls).toBe(0);
  });

  it("answers 404 for an order that is not there and never decodes the photo", async () => {
    const res = await upload("pena", "po_not_there");
    expect(res.statusCode).toBe(404);
    expect(cleaned.calls).toBe(0);
  });

  it("answers 409 for an order not called in and never decodes the photo", async () => {
    const other = json(await open(w, "mikko", grill)).id as string;
    const res = await upload("mikko", other);
    expect(errorOf(res).code).toBe("not_placed");
    expect(cleaned.calls).toBe(0);
  });

  it("decodes the holder's photo once and keeps it", async () => {
    const res = await upload("pena");
    expect(res.statusCode).toBe(201);
    expect(cleaned.calls).toBe(1);
  });

  it("answers a retried upload with its first answer, even once the order moved on (E2)", async () => {
    const first = await upload("pena", id, "replay-key-0001");
    expect(first.statusCode).toBe(201);
    await w.call("pena", "POST", `/api/pizza/orders/${id}/undo`, {});
    const again = await upload("pena", id, "replay-key-0001");
    expect(again.statusCode).toBe(201);
    expect(json(again)).toEqual(json(first));
    expect(cleaned.calls).toBe(1);
    const { rows } = await pool.query(`SELECT count(*)::int AS n FROM pizza_receipts`);
    expect(rows[0]).toEqual({ n: 1 });
  });
});
