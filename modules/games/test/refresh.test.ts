import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { readFile } from "node:fs/promises";
import type pg from "pg";
import { refresh } from "../src/refresh.js";
import { DATABASE_URL, PILOTS, RACING, STAND_IN, freshDatabase, scalar, world } from "./helpers.js";
import type { World } from "./helpers.js";

interface Raw {
  id: string;
  name: string;
  aliases: string[];
  icon_hash?: string;
  cover_image_hash?: string;
  third_party_skus: { distributor: string; id: string; sku: string }[];
}
const standIn = async () =>
  JSON.parse(await readFile(STAND_IN, "utf8")) as [Raw, Raw, Raw, ...Raw[]];

interface Changed {
  game: { id: string };
  changed: string[];
}

describe.skipIf(!DATABASE_URL)("the daily refresh's renames", () => {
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
      "TRUNCATE games_entries, games_event, games_outbox, games_outbox_tenants, games_tenants, games_list",
    );
    await pool.query("UPDATE games_list_state SET version = 0");
    w = await world(pool);
    await w.refresh();
    await w.counted("demo", [
      { application_id: null, name: "Racing League" },
      { application_id: null, name: "Space Pilots" },
    ]);
  });

  const changes = () =>
    w
      .events()
      .filter((e) => e.type === "games.game.changed")
      .map((e) => e.data as unknown as Changed);

  it("keeps the art hashes and other stores' skus of a list that changed only there", async () => {
    const raw = await standIn();
    raw[0].icon_hash = "racing_league_icon_2";
    raw[1].third_party_skus.push({ distributor: "epic", id: "pilots", sku: "pilots" });
    expect(await w.refresh(() => Promise.resolve(raw))).toMatchObject({ changed: true });
    expect(await scalar(pool, `SELECT icon_hash FROM games_list WHERE id = '${raw[0].id}'`)).toBe(
      "racing_league_icon_2",
    );
    raw[2].cover_image_hash = "block_builders_cover_2";
    expect(await w.refresh(() => Promise.resolve(raw))).toMatchObject({ changed: true });
    expect(await w.refresh(() => Promise.resolve(raw))).toMatchObject({ changed: false });
  });

  it("renames the events a refresh missed once the list had already committed", async () => {
    const raw = await standIn();
    raw[0].name = "Racing League II";
    // The list commits, then the per-event renames never run (a restart, one event failing).
    await w.refresh(() => Promise.resolve(raw));
    const r = await refresh(w.deps, () => Promise.resolve(raw));
    expect(r).toMatchObject({ ok: true, changed: false });
    expect(await scalar(pool, `SELECT name FROM games_entries WHERE id = '${RACING}'`)).toBe(
      "Racing League II",
    );
    expect(changes().map((c) => c.game.id)).toEqual([RACING]);
    await refresh(w.deps, () => Promise.resolve(raw));
    expect(changes()).toHaveLength(1);
  });

  it("names what the refresh changed: aliases and the Steam sku are not the name", async () => {
    const raw = await standIn();
    raw[0].aliases = ["Racing League Online", "RL"];
    raw[1].third_party_skus = [{ distributor: "steam", id: "1000999", sku: "1000999" }];
    await refresh(w.deps, () => Promise.resolve(raw));
    const byId = new Map(changes().map((c) => [c.game.id, c.changed]));
    expect(byId.get(RACING)).toEqual(["discord"]);
    expect(byId.get(PILOTS)).toEqual(["store_ids", "store_links"]);
  });

  it("says nothing of a Discord rename the organiser's own name hides", async () => {
    await w.call("moderator", "PATCH", `/api/games/catalogue/${PILOTS}`, {
      revision: 1,
      name: "Pilots!",
    });
    const before = changes().length;
    const raw = await standIn();
    raw[1].name = "Space Pilots Remastered";
    raw[1].aliases = ["SpacePilots"];
    await refresh(w.deps, () => Promise.resolve(raw));
    const after = changes().slice(before);
    expect(after.map((c) => c.game.id)).toEqual([PILOTS]);
    expect(after[0]?.changed).not.toContain("name");
  });
});
