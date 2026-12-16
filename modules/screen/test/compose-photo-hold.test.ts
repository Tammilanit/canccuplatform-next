/**
 * The event's `photo_pop_seconds` reaches the screens (#1184, r5-08a): a zone's photo pop and its
 * wall's featured photo hold for it, as the photo list's `featured_until` says, not the 45 s default.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ZoneComposed } from "../src/compose/state.js";
import { ADMIN, CTX, HOST, iso, setUp, world } from "./coverage-world.js";
import { DATABASE_URL, TENANTS, harness, png, upload } from "./helpers.js";
import type { Harness } from "./helpers.js";

/** How long each photo in the zone's views pops (a pop's `since`–`until`, a wall's `featured_`), in s. */
function holds(z: ZoneComposed): number[] {
  const out: number[] = [];
  JSON.stringify(z.views.landscape, (_k, v: unknown) => {
    const o = v as Record<string, unknown> | null;
    const [since, until] = [o?.since ?? o?.featured_since, o?.until ?? o?.featured_until];
    if (typeof since === "string" && typeof until === "string" && o?.url !== undefined)
      out.push((Date.parse(until) - Date.parse(since)) / 1000);
    return v;
  });
  return out;
}

describe.skipIf(!DATABASE_URL)("the event's photo pop length on the screens", () => {
  let h: Harness;
  let compose: (type: string) => Promise<ZoneComposed>;

  beforeAll(async () => {
    TENANTS[HOST] = CTX;
    h = await harness();
    ({ compose } = await setUp(h, world(), { photo_pop_seconds: 120 }));
    const fields = { posted_at: iso(h.clock.now), caption: "Party" };
    const res = await upload(h, "/api/screen/photos", await png(8), "party.png", { ...ADMIN, fields }); // prettier-ignore
    expect(res.statusCode).toBe(201);
    // The slot opens at the photo's arrival, the database's `now()`, not the world's NOW: on a
    // loaded CI runner the harness took over a second before the upload, so a second after NOW
    // fell before the slot and no photo popped. Compose a second into the slot instead.
    const id = res.json<{ id: string }>().id;
    const { rows } = await h.pool.query<{ created_at: Date }>("SELECT created_at FROM screen_photos WHERE id = $1", [id]); // prettier-ignore
    h.clock.now = (rows[0] as { created_at: Date }).created_at.getTime() + 1_000;
  });
  afterAll(async () => {
    await h.close();
  });

  it("holds the photo pop for it", async () => {
    expect(holds(await compose("photo_pop"))).toEqual([120]);
  });

  it("holds the wall's featured photo for it", async () => {
    expect(holds(await compose("photo"))).toEqual([120]);
  });
});
