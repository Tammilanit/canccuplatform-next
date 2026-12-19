import { readFile } from "node:fs/promises";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type pg from "pg";
import {
  ARENA,
  BLOCKS,
  DATABASE_URL,
  DELVERS,
  KART,
  PILOTS,
  RACING,
  STAND_IN,
  freshDatabase,
  scalar,
  types,
  world,
} from "./helpers.js";
import type { World } from "./helpers.js";

interface G {
  id: string;
  name: string;
  status: string;
  discord: { application_ids: string[]; name_aliases: string[] };
  store_ids: Record<string, string>;
}
const ids = (games: G[]) => games.map((g) => g.id);

describe.skipIf(!DATABASE_URL)("the event's catalogue", () => {
  let pool: pg.Pool;
  let w: World;
  beforeAll(async () => {
    pool = await freshDatabase();
  });
  afterAll(async () => {
    await pool.end();
  });
  beforeEach(async () => {
    await pool.query(
      "TRUNCATE games_entries, games_event, games_outbox, games_outbox_tenants, games_tenants",
    );
    w = await world(pool);
    await w.refresh();
  });

  const list = async (host = "demo.test", who: string | null = null) =>
    (await w.call(who, "GET", "/api/games/catalogue", undefined, host)).json<{
      catalogue_version: number;
      featured: string[];
      games: G[];
    }>();

  it("enters a listed game at its first count, by id or by name, and nothing else", async () => {
    await w.counted("demo", [
      { application_id: "100000000000000001", name: "Racing League" },
      { application_id: null, name: "  space   PILOTS " },
      { application_id: null, name: "My homebrew thing" },
      { application_id: "199999999999999999", name: "Not On The List" },
    ]);
    const body = await list();
    expect(ids(body.games).sort()).toEqual([RACING, PILOTS].sort());
    expect(body.catalogue_version).toBe(2);
    expect(types(w.events())).toEqual(["games.game.added", "games.game.added"]);
    expect(w.events()[0]?.data.actor_user_id).toBeNull();
    const racing = body.games.find((g) => g.id === RACING);
    expect(racing).toMatchObject({
      name: "Racing League",
      discord: {
        application_ids: ["100000000000000001"],
        name_aliases: ["Racing League", "Racing League Online"],
      },
      store_ids: { steam: "1000001" },
      status: "active",
    });
    // A second count of the same games changes nothing.
    await w.counted("demo", [{ application_id: "100000000000000001", name: "Racing League" }]);
    expect((await list()).catalogue_version).toBe(2);
  });

  it("enters a listed game by its application id though an entry has its name", async () => {
    // Discord's list has many games that share a name; the bot counts by the id first.
    const standIn = JSON.parse(await readFile(STAND_IN, "utf8")) as unknown[];
    const twin = { id: "100000000000000099", name: "Racing League", aliases: [] };
    await w.refresh(() => Promise.resolve([...standIn, { ...twin, third_party_skus: [] }]));
    await w.counted("demo", [{ application_id: "100000000000000001", name: "Racing League" }]);
    await w.counted("demo", [{ application_id: twin.id, name: "Racing League" }]);
    expect(ids((await list()).games).sort()).toEqual([RACING, `g_${twin.id}`].sort());
    expect(types(w.events())).toEqual(["games.game.added", "games.game.added"]);
    // A name alone still finds the entry that has it, and enters nothing.
    await w.counted("demo", [{ application_id: null, name: "racing league" }]);
    expect(w.events()).toHaveLength(2);
  });

  it("gives a game the same id at two events and before its first play", async () => {
    const before = await w.call(null, "GET", `/api/games/catalogue/${ARENA}`);
    expect(before.statusCode).toBe(200);
    expect(before.json()).toMatchObject({ id: ARENA, name: "Tactical Arena", status: "active" });
    await w.counted("demo", [{ application_id: null, name: "Tactical Arena 2" }]);
    await w.counted("two", [{ application_id: "100000000000000004", name: "Tactical Arena" }]);
    expect(ids((await list()).games)).toEqual([ARENA]);
    expect(ids((await list("two.test")).games)).toEqual([ARENA]);
    expect(
      (await w.call(null, "GET", "/api/games/catalogue/g_199999999999999999")).statusCode,
    ).toBe(404);
  });

  it("searches Discord's list by name and alias, paged", async () => {
    const page = async (q: string, extra = "") =>
      (await w.call(null, "GET", `/api/games/catalogue?q=${encodeURIComponent(q)}${extra}`)).json<{
        games: G[];
        next_offset: number | null;
      }>();
    expect(ids((await page("pilots")).games)).toEqual([PILOTS]);
    expect(ids((await page("racing league online")).games)).toEqual([RACING]);
    expect((await page("homebrew")).games).toEqual([]);
    const first = await page("a", "&limit=2");
    expect(first.games).toHaveLength(2);
    expect(first.next_offset).toBe(2);
    const rest = await page("a", "&limit=100&offset=2");
    expect(rest.next_offset).toBeNull();
    expect(new Set([...ids(first.games), ...ids(rest.games)]).size).toBe(
      first.games.length + rest.games.length,
    );
    expect((await w.call(null, "GET", "/api/games/catalogue?q=a&limit=0")).statusCode).toBe(400);
  });

  it("keeps Main games with no cap, in their order, and enters listed games", async () => {
    const main = [DELVERS, KART, BLOCKS, ARENA, PILOTS, RACING];
    expect(
      (await w.call("member", "PUT", "/api/games/featured", { game_ids: main })).statusCode,
    ).toBe(403);
    const r = await w.call("moderator", "PUT", "/api/games/featured", { game_ids: main });
    expect(r.statusCode).toBe(200);
    expect(r.json<{ featured: string[] }>().featured).toEqual(main);
    expect(ids((await list()).games)).toEqual(main);
    expect(w.audit.map((a) => a.action)).toEqual(["games.featured.set"]);
    const bad = await w.call("moderator", "PUT", "/api/games/featured", {
      game_ids: ["g_199999999999999999"],
    });
    expect(bad.statusCode).toBe(404);
  });

  it("orders Tournament's picker: Main games, then player-time, then followers, then the snapshot (D9 A)", async () => {
    await w.counted(
      "demo",
      [
        "Racing League",
        "Space Pilots",
        "Block Builders",
        "Kart Party",
        "Dungeon Delvers",
        "Rhythm Rush",
      ].map((name) => ({ application_id: null, name })),
    );
    await w.call("moderator", "PUT", "/api/games/featured", { game_ids: [KART] });
    w.played.set(
      "demo",
      new Map([
        [PILOTS, 30],
        [RACING, 90],
      ]),
    );
    w.followers.set(
      "demo",
      new Map([
        [BLOCKS, 2],
        [DELVERS, 5],
        [RACING, 100],
      ]),
    );
    await pool.query("SELECT set_config('lanstage.tenant', 'demo', false)");
    await pool.query(
      "UPDATE games_event SET snapshot = $1, catalogue_version = catalogue_version + 1",
      [["g_100000000000000008", BLOCKS]],
    );
    expect(ids((await list()).games)).toEqual([
      KART,
      RACING,
      PILOTS,
      DELVERS,
      BLOCKS,
      "g_100000000000000008",
    ]);
  });

  it("answers with the rest of the order while the bot or Notify does not (E2)", async () => {
    await w.counted("demo", [
      { application_id: null, name: "Racing League" },
      { application_id: null, name: "Space Pilots" },
    ]);
    w.played.set("demo", null);
    w.followers.set("demo", new Map([[PILOTS, 1]]));
    expect(ids((await list()).games)).toEqual([PILOTS, RACING]);
    w.followers.set("demo", null);
    w.now = new Date(w.now.getTime() + 61_000);
    expect(ids((await list()).games)).toEqual([RACING, PILOTS]);
  });

  it("serves the ordered list from the cache until the catalogue changes", async () => {
    await w.counted("demo", [
      { application_id: null, name: "Racing League" },
      { application_id: null, name: "Space Pilots" },
    ]);
    expect(ids((await list()).games)).toEqual([RACING, PILOTS]);
    w.played.set("demo", new Map([[PILOTS, 10]]));
    expect(ids((await list()).games)).toEqual([RACING, PILOTS]);
    w.now = new Date(w.now.getTime() + 61_000);
    expect(ids((await list()).games)).toEqual([PILOTS, RACING]);
  });

  it("follows the event's info-page mode and switch", async () => {
    expect(
      (await w.call(null, "GET", "/api/games/catalogue", undefined, "closed.test")).statusCode,
    ).toBe(403);
    expect(
      (await w.call("member", "GET", "/api/games/catalogue", undefined, "closed.test")).statusCode,
    ).toBe(200);
    expect(
      (await w.call("admin", "GET", "/api/games/catalogue", undefined, "off.test")).statusCode,
    ).toBe(404);
    await w.counted("off", [{ application_id: null, name: "Racing League" }]);
    expect(await scalar(pool, "SELECT count(*)::int AS n FROM games_outbox")).toBe(0);
  });
});
