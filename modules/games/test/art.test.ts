/** The art order and its copy on the event's files (contracts/games.md, Art). */
import { existsSync, readdirSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type pg from "pg";
import { withTenant } from "@lanstage/kit";
import { sweepArt } from "../src/art.js";
import { fileArt } from "../src/list.js";
import {
  BLOCKS,
  DATABASE_URL,
  KART,
  PILOTS,
  RACING,
  STAND_IN,
  TRUNCATE,
  freshDatabase,
  picture,
  scalar,
  world,
} from "./helpers.js";
import type { World } from "./helpers.js";

interface Pic {
  url: string;
  width: number;
  height: number;
}
interface G {
  id: string;
  revision: number;
  cover_url: string | null;
  art: { icon: Pic | null; cover: Pic | null };
}

const STEAM = "https://cdn.cloudflare.steamstatic.com/steam/apps";
const DISCORD = "https://cdn.discordapp.com/app-icons";
const HERO = `${STEAM}/1000001/library_hero.jpg`;
const CAPSULE = `${STEAM}/1000002/capsule_616x353.jpg`;
const BLOCKS_COVER = `${DISCORD}/100000000000000003/cv3.png?size=1024`;
const BLOCKS_ICON = `${DISCORD}/100000000000000003/ic3.png?size=256`;
const KART_ICON = `${DISCORD}/100000000000000005/ic5.png?size=256`;

/** The stand-in with Discord's icons and a cover on two games without a Steam sku. */
async function artList(): Promise<unknown> {
  const list = JSON.parse(await readFile(STAND_IN, "utf8")) as Record<string, unknown>[];
  const set = (id: string, v: Record<string, unknown>) =>
    Object.assign(list.find((g) => g.id === id) as object, v);
  set("100000000000000003", { icon_hash: "ic3", cover_image_hash: "cv3" });
  set("100000000000000005", { icon_hash: "ic5" });
  return list;
}

describe.skipIf(!DATABASE_URL)("game art", () => {
  let pool: pg.Pool;
  let w: World;
  beforeAll(async () => {
    pool = await freshDatabase();
  });
  afterAll(async () => {
    await pool.end();
  });
  beforeEach(async () => {
    await pool.query(`${TRUNCATE}, games_list`);
    await pool.query("UPDATE games_list_state SET version = 0");
    w = await world(pool);
    await w.refresh(artList);
    w.art.set(HERO, await picture(3840, 1240));
    w.art.set(`${STEAM}/1000001/capsule_616x353.jpg`, await picture(616, 353));
    w.art.set(CAPSULE, await picture(616, 353));
    w.art.set(BLOCKS_COVER, await picture(1024, 1024));
    w.art.set(BLOCKS_ICON, await picture(256, 256));
    w.art.set(KART_ICON, await picture(128, 128));
    await w.counted("demo", [
      { application_id: "100000000000000001", name: "Racing League" },
      { application_id: "100000000000000002", name: "Space Pilots" },
      { application_id: "100000000000000003", name: "Block Builders" },
      { application_id: "100000000000000005", name: "Kart Party" },
    ]);
  });

  const sweep = (tenant = "demo") => withTenant(tenant, () => sweepArt(w.deps));
  const game = async (id: string, host = "demo.test") =>
    (await w.call(null, "GET", `/api/games/catalogue/${id}`, undefined, host)).json<G>();
  const files = (tenant = "demo") => {
    const dir = join(w.filesDir, tenant, "games", "art");
    return existsSync(dir) ? readdirSync(dir) : [];
  };

  it("a game with a Steam sku gets library_hero, with its own width", async () => {
    await sweep();
    const g = await game(RACING);
    expect(g.art.cover).toMatchObject({ width: 2560, height: 827 });
    expect(g.cover_url).toBe(g.art.cover?.url);
    expect(g.cover_url).toMatch(/^\/api\/games\/art\/[a-z0-9_-]+\.webp$/);
  });

  it("without library_hero, the capsule", async () => {
    await sweep();
    expect((await game(PILOTS)).art.cover).toMatchObject({ width: 616, height: 353 });
    expect(w.fetched).toContain(`${STEAM}/1000002/library_hero.jpg`);
  });

  it("without a sku, Discord's cover; else no picture, and never the icon as one", async () => {
    await sweep();
    const blocks = await game(BLOCKS);
    expect(blocks.art.cover).toMatchObject({ width: 1024 });
    expect(blocks.art.icon).toMatchObject({ width: 256, height: 256 });
    const kart = await game(KART);
    expect(kart.art.icon).toMatchObject({ width: 128 });
    expect(kart.art.cover).toBeNull();
    expect(kart.cover_url).toBeNull();
  });

  it("art is copied once, on the event's quota, and served from the event's hostname", async () => {
    await sweep();
    const asked = w.fetched.length;
    const used = w.quota.used;
    expect(used).toBeGreaterThan(0);
    await sweep();
    expect(w.fetched.length).toBe(asked);
    expect(w.quota.used).toBe(used);
    expect(files()).toHaveLength(5);
    const url = (await game(RACING)).cover_url as string;
    const served = await w.call(null, "GET", url);
    expect(served.statusCode).toBe(200);
    expect(served.headers["content-type"]).toBe("image/webp");
    expect((await w.call(null, "GET", url, undefined, "two.test")).statusCode).toBe(404);
    // The catalogue carries the art, so Tournament, Moments and Screen read it as they are.
    const list = (await w.call(null, "GET", "/api/games/catalogue")).json<{ games: G[] }>();
    expect(list.games.find((x) => x.id === RACING)?.cover_url).toBe(url);
  });

  it("a full quota copies nothing and tries again later", async () => {
    w.quota.refuse = true;
    await sweep();
    expect((await game(RACING)).cover_url).toBeNull();
    expect(files()).toEqual([]);
    expect(await scalar(pool, "SELECT count(*)::int FROM games_art")).toBe(0);
    w.quota.refuse = false;
    w.now = new Date(w.now.getTime() + 7 * 3600_000);
    await sweep();
    expect((await game(RACING)).cover_url).not.toBeNull();
  });

  it("a copy that failed between its two steps is cleaned up and its bytes given back", async () => {
    const dir = w.deps.files.dir;
    // A file where the event's folder would be: the write fails after the reserve committed.
    w.deps.files.dir = join(STAND_IN, "nowhere");
    await sweep();
    // Every copy of the round failed after its reserve: five rows wait for the cleanup.
    expect(await scalar(pool, "SELECT count(*)::int FROM games_art WHERE state = 'writing'")).toBe(
      5,
    );
    expect(w.quota.used).toBeGreaterThan(0);
    w.deps.files.dir = dir;
    w.now = new Date(w.now.getTime() + 20 * 60_000);
    await sweep();
    expect(await scalar(pool, "SELECT count(*)::int FROM games_art WHERE state <> 'ready'")).toBe(
      0,
    );
    expect((await game(RACING)).cover_url).not.toBeNull();
    const ready = Number(await scalar(pool, "SELECT coalesce(sum(bytes), 0)::int FROM games_art"));
    expect(w.quota.used).toBe(ready);
  });

  it("the organiser replaces a game's art; the sweep keeps it, the old copy goes", async () => {
    await sweep();
    const before = await game(RACING);
    const png = await picture(800, 450);
    const r = await w.app.inject({
      method: "PUT",
      url: `/api/games/catalogue/${RACING}/cover`,
      headers: {
        host: "demo.test",
        cookie: "lanstage_session=moderator",
        "content-type": "image/jpeg",
      },
      payload: png,
    });
    expect(r.statusCode).toBe(200);
    const after = r.json<G>();
    expect(after.art.cover).toMatchObject({ width: 800, height: 450 });
    expect(after.cover_url).not.toBe(before.cover_url);
    expect((await w.call(null, "GET", before.cover_url as string)).statusCode).toBe(404);
    expect(w.events().at(-1)).toMatchObject({
      type: "games.game.changed",
      data: { changed: ["cover_url"] },
    });
    expect(w.audit.at(-1)).toMatchObject({ action: "games.game.changed", target: { id: RACING } });
    await w.call(null, "GET", "/api/games/catalogue");
    await sweep();
    expect((await game(RACING)).cover_url).toBe(after.cover_url);
    const ready = Number(await scalar(pool, "SELECT coalesce(sum(bytes), 0)::int FROM games_art"));
    expect(w.quota.used).toBe(ready);
    expect(files()).toHaveLength(5);
  });

  const upload = async (id: string, width = 800, height = 450) =>
    w.app.inject({
      method: "PUT",
      url: `/api/games/catalogue/${id}/cover`,
      headers: {
        host: "demo.test",
        cookie: "lanstage_session=moderator",
        "content-type": "image/jpeg",
      },
      payload: await picture(width, height),
    });

  it("an upload before the sweep leaves the icon to the sweep", async () => {
    expect((await upload(BLOCKS)).statusCode).toBe(200);
    await sweep();
    const g = await game(BLOCKS);
    expect(g.art.icon).toMatchObject({ width: 256 });
    expect(g.art.cover).toMatchObject({ width: 800 });
  });

  it("a moderator's Steam id brings Steam's art, never over the organiser's own", async () => {
    await sweep();
    expect((await upload(RACING)).statusCode).toBe(200);
    const steam = async (id: string, sku: string) => {
      const { revision } = await game(id);
      const r = await w.call("moderator", "PATCH", `/api/games/catalogue/${id}`, {
        revision,
        store_ids: { steam: sku },
      });
      expect(r.statusCode).toBe(200);
    };
    w.art.set(`${STEAM}/1000005/library_hero.jpg`, await picture(3840, 1240));
    w.art.set(`${STEAM}/1000003/library_hero.jpg`, await picture(1920, 620));
    w.art.set(`${STEAM}/1000009/library_hero.jpg`, await picture(3000, 1000));
    await steam(KART, "1000005");
    await steam(BLOCKS, "1000003");
    await steam(RACING, "1000009");
    await sweep();
    expect((await game(KART)).art.cover).toMatchObject({ width: 2560 });
    expect((await game(BLOCKS)).art.cover).toMatchObject({ width: 1920 });
    expect((await game(RACING)).art.cover).toMatchObject({ width: 800 });
    const ready = Number(await scalar(pool, "SELECT coalesce(sum(bytes), 0)::int FROM games_art"));
    expect(w.quota.used).toBe(ready);
  });

  it("a Steam id set while the sweep fetches the old picture is looked for next round", async () => {
    w.art.set(`${STEAM}/1000003/library_hero.jpg`, await picture(1920, 620));
    const fetch = w.deps.art.fetch;
    let rearmed = false;
    w.deps.art.fetch = async (url) => {
      if (url === BLOCKS_COVER && !rearmed) {
        rearmed = true;
        const { revision } = await game(BLOCKS);
        const r = await w.call("moderator", "PATCH", `/api/games/catalogue/${BLOCKS}`, {
          revision,
          store_ids: { steam: "1000003" },
        });
        expect(r.statusCode).toBe(200);
      }
      return fetch(url);
    };
    try {
      await sweep();
    } finally {
      w.deps.art.fetch = fetch;
    }
    expect(rearmed).toBe(true);
    await sweep();
    expect((await game(BLOCKS)).art.cover).toMatchObject({ width: 1920 });
  });

  it("an upload whose audit fails gives its reserved bytes back", async () => {
    await sweep();
    const used = w.quota.used;
    w.deps.audit = () => Promise.reject(new Error("tenants is down"));
    expect((await upload(RACING)).statusCode).toBe(500);
    expect(w.quota.used).toBe(used);
    expect(await scalar(pool, "SELECT count(*)::int FROM games_art WHERE state <> 'ready'")).toBe(
      0,
    );
  });

  it("an upload needs the moderate right and a picture of at most 2 MB", async () => {
    const send = (who: string, body: Buffer, type = "image/jpeg") =>
      w.app.inject({
        method: "PUT",
        url: `/api/games/catalogue/${RACING}/cover`,
        headers: { host: "demo.test", cookie: `lanstage_session=${who}`, "content-type": type },
        payload: body,
      });
    expect((await send("crew", await picture(10, 10))).statusCode).toBe(403);
    expect((await send("moderator", Buffer.from("not a picture"))).statusCode).toBe(400);
    expect((await send("moderator", Buffer.alloc(2 * 1024 * 1024 + 1))).statusCode).toBe(413);
  });

  it("a deleted event's art goes with it", async () => {
    await sweep();
    const { handlePlatformEvent } = await import("../src/consumer.js");
    await handlePlatformEvent(w.deps, {
      id: "d1",
      type: "tenants.tenant.deleted",
      source: "tenants",
      data: { tenant_id: "demo" },
    } as never);
    expect(files()).toEqual([]);
    expect(await scalar(pool, "SELECT count(*)::int FROM games_art")).toBe(0);
  });
});

describe("the stand-in's art", () => {
  const art = fileArt(STAND_IN);
  it("reads a Discord link's picture from the demo's own files, by its hash", async () => {
    const icon = await art(`${DISCORD}/100000000000000002/space_pilots_icon.png?size=256`);
    expect(icon?.subarray(1, 4).toString()).toBe("PNG");
    const cover = await art(`${DISCORD}/100000000000000002/space_pilots_cover.png?size=1024`);
    expect(cover?.subarray(0, 2)).toEqual(Buffer.from([0xff, 0xd8]));
  });

  it("answers nothing for Steam, an unknown hash or any other link", async () => {
    for (const link of [
      `${STEAM}/1000002/library_hero.jpg`,
      `${DISCORD}/100000000000000002/nope.png?size=256`,
      `${DISCORD}/100000000000000002/..%2Fgames-list.png`,
      "https://example.org/space_pilots_icon.png",
    ])
      expect(await art(link)).toBeNull();
  });
});
