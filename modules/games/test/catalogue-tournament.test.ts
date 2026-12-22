/**
 * Tournament's read of the catalogue (contracts/games.md, For Tournament; #1418): the session's
 * game picker gets the event's active games in the order in every info-page mode and in a draft
 * event, as a module, while a guest's read still follows the mode.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type pg from "pg";
import { ServiceIdentity } from "@lanstage/kit";
import { DATABASE_URL, PILOTS, RACING, SERVICE_KEY, TRUNCATE, BLOCKS, freshDatabase, world } from "./helpers.js"; // prettier-ignore
import type { World } from "./helpers.js";

interface Read {
  catalogue_version: number;
  featured: string[];
  games: { id: string; name: string; status: string }[];
}

const MODES = [
  { mode: "public", tenant: "demo", host: "demo.test" },
  { mode: "draft", tenant: "draft", host: "draft.test" },
  { mode: "sign_in", tenant: "closed", host: "closed.test" },
  { mode: "venue_only", tenant: "venue", host: "venue.test" },
];

describe.skipIf(!DATABASE_URL)("Tournament's read of the catalogue", () => {
  let pool: pg.Pool;
  let w: World;
  beforeAll(async () => {
    pool = await freshDatabase();
  });
  afterAll(async () => {
    await pool.end();
  });
  beforeEach(async () => {
    await pool.query(TRUNCATE);
    w = await world(pool);
    await w.refresh();
  });

  const as = (module: string) => new ServiceIdentity({ module, key: SERVICE_KEY }).headers("games");
  const read = (tenant: string, module = "tournament") =>
    w.app.inject({ url: `/internal/games/catalogue/active?tenant_id=${tenant}`, headers: as(module) }); // prettier-ignore

  it.each(MODES)(
    "answers the active games in the order in a $mode event",
    async ({ tenant, host }) => {
      await w.counted(tenant, ["Racing League", "Space Pilots", "Block Builders"].map((name) => ({ application_id: null, name }))); // prettier-ignore
      // The order is not the name's: Main games first, then player-time.
      expect((await w.call("moderator", "PUT", "/api/games/featured", { game_ids: [PILOTS] }, host)).statusCode).toBe(200); // prettier-ignore
      w.played.set(tenant, new Map([[BLOCKS, 5]]));
      w.now = new Date(w.now.getTime() + 61_000);
      expect((await w.call("crew", "PUT", `/api/games/catalogue/${RACING}/ignored`, undefined, host)).statusCode).toBe(200); // prettier-ignore
      const res = await read(tenant);
      expect(res.statusCode).toBe(200);
      const body = res.json<Read>();
      expect(body.games.map((g) => g.id)).toEqual([PILOTS, BLOCKS]);
      expect(body.games.map((g) => g.name)).toEqual(["Space Pilots", "Block Builders"]);
      expect(body.featured).toEqual([PILOTS]);
    },
  );

  it("widens nothing a guest may read", async () => {
    for (const host of ["draft.test", "closed.test", "venue.test"])
      expect((await w.call(null, "GET", "/api/games/catalogue", undefined, host)).statusCode).toBe(403); // prettier-ignore
  });

  it("is Tournament's alone, and not at an event where games are off", async () => {
    expect((await read("demo")).statusCode).toBe(200);
    expect((await read("demo", "bot")).statusCode).toBe(403);
    expect((await read("demo", "screen")).statusCode).toBe(403);
    expect((await w.app.inject({ url: "/internal/games/catalogue/active?tenant_id=demo" })).statusCode).toBe(401); // prettier-ignore
    expect((await read("off")).statusCode).toBe(404);
    expect((await read("nowhere")).statusCode).toBe(404);
  });
});
