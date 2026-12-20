import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type pg from "pg";
import { keyOf, parseList } from "../src/list.js";
import { DATABASE_URL, SERVICE_KEY, freshDatabase, scalar, world } from "./helpers.js";
import type { World } from "./helpers.js";
import { ServiceIdentity } from "@lanstage/kit";

describe("Discord's list as it comes", () => {
  it("keeps applications with an id and a name, their aliases and Steam sku", () => {
    const games = parseList([
      {
        id: "100000000000000001",
        name: " Racing League ",
        aliases: ["RL", "Racing League", ""],
        third_party_skus: [{ distributor: "steam", sku: "42" }],
      },
      { id: "not-a-snowflake", name: "Nope" },
      { id: "100000000000000002" },
      "junk",
    ]);
    expect(games).toEqual([
      expect.objectContaining({
        id: "100000000000000001",
        name: "Racing League",
        aliases: ["RL"],
        steam_sku: "42",
      }),
    ]);
  });

  it("matches names trimmed, spaces folded, without case", () => {
    expect(keyOf("  Racing\t League ")).toBe("racing league");
  });

  it("refuses an answer that is not a list", () => {
    expect(() => parseList({ message: "rate limited" })).toThrow();
  });
});

describe.skipIf(!DATABASE_URL)("the daily refresh", () => {
  let pool: pg.Pool;
  let w: World;
  beforeAll(async () => {
    pool = await freshDatabase();
  });
  afterAll(async () => {
    await pool.end();
  });
  beforeEach(async () => {
    await pool.query("TRUNCATE games_list");
    await pool.query("UPDATE games_list_state SET version = 0, last_error = NULL");
    w = await world(pool);
  });

  const count = async () => Number(await scalar(pool, "SELECT count(*) AS n FROM games_list"));

  it("stores the list and bumps the version only when it changed", async () => {
    expect(await w.refresh()).toMatchObject({ ok: true, version: 1, changed: true });
    expect(await count()).toBe(8);
    expect(await w.refresh()).toMatchObject({ ok: true, version: 1, changed: false });
  });

  it("keeps the last good list while a refresh fails", async () => {
    await w.refresh();
    const failed = await w.refresh(() => Promise.reject(new Error("Discord answered 503")));
    expect(failed).toMatchObject({ ok: false, version: 1 });
    expect(await w.refresh(() => Promise.resolve([]))).toMatchObject({ ok: false, version: 1 });
    expect(await w.refresh(() => Promise.resolve({ message: "nope" }))).toMatchObject({
      ok: false,
    });
    expect(await count()).toBe(8);
    expect(await scalar(pool, "SELECT last_error FROM games_list_state")).toMatch(/not an array/);
  });

  it("gives the bot the list's ids, names and aliases by version", async () => {
    await w.refresh();
    const headers = new ServiceIdentity({ module: "bot", key: SERVICE_KEY }).headers("games");
    const all = await w.app.inject({ url: "/internal/games/list", headers });
    expect(all.statusCode).toBe(200);
    const body = all.json<{
      version: number;
      games: { id: string; name: string; aliases: string[] }[];
    }>();
    expect(body.version).toBe(1);
    expect(body.games).toContainEqual({
      id: "100000000000000002",
      name: "Space Pilots",
      aliases: ["SpacePilots"],
    });
    const same = await w.app.inject({ url: "/internal/games/list?since_version=1", headers });
    expect(same.json()).toEqual({ version: 1, unchanged: true });
    const other = new ServiceIdentity({ module: "screen", key: SERVICE_KEY }).headers("games");
    expect((await w.app.inject({ url: "/internal/games/list", headers: other })).statusCode).toBe(
      403,
    );
  });
});
