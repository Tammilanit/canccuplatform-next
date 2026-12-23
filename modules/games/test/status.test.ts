/**
 * Admin's status read (contracts/games.md, For admin; #745): how many games are being played in
 * the newest counted minute, for the Games row of the Modules card.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type pg from "pg";
import { ServiceIdentity } from "@lanstage/kit";
import { DATABASE_URL, SERVICE_KEY, TRUNCATE, freshDatabase, world } from "./helpers.js";
import type { World } from "./helpers.js";

const MIN = 60_000;
const racing = (players: number) => ({ application_id: "100000000000000001", name: "Racing League", players }); // prettier-ignore
const painter = (players: number) => ({ application_id: "100000000000000006", name: "Pixel Painter", players }); // prettier-ignore

describe.skipIf(!DATABASE_URL)("admin's status read", () => {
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
  const status = (module = "admin") =>
    w.app.inject({ url: "/internal/games/status?tenant_id=demo", headers: as(module) });

  it("counts the games played in the newest minute", async () => {
    await w.counted("demo", [racing(3)]);
    w.now = new Date(w.now.getTime() + MIN);
    await w.counted("demo", [racing(2), painter(1)]);
    const res = await status();
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ playing: 2, counted_at: w.now.toISOString() });
  });

  it("counts none when no minute is counted, or the newest is old", async () => {
    expect((await status()).json()).toEqual({ playing: 0, counted_at: null });
    await w.counted("demo", [racing(3)]);
    const counted = w.now.toISOString();
    w.now = new Date(w.now.getTime() + 10 * MIN);
    expect((await status()).json()).toEqual({ playing: 0, counted_at: counted });
  });

  it("answers admin alone", async () => {
    expect((await status("screen")).statusCode).toBe(403);
  });
});
