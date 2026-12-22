// A session's game art copy is never undone inline (#1431, the #1274 pattern): a copy is staged
// and recorded "to drop" before the write that keeps it, so a write that fails leaves it to the
// upkeep's sweep after its grace; a copy a committed write replaced is recorded due in that write's
// transaction. The sweep forgets each in tenants, deletes it and gives its bytes back, once, again
// at the next upkeep while tenants is down.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { KitError, withTenant } from "@lanstage/kit";
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { PENDING_GRACE_MS, sweepFiles } from "../src/file-drops.js";
import { NO_ART, keepArt, stageArts } from "../src/game-art.js";
import {
  DATABASE_URL,
  TRUNCATE,
  createSession,
  freshDatabase,
  sessionOf,
  world,
} from "./helpers.js";
import type { World } from "./helpers.js";
import { artImage } from "./art-image.js";

let pool: pg.Pool;
let w: World;

const QUAKE = { id: null, name: "Old Quake" };
const STEAM = "https://store.steampowered.com/app/2310/Quake/";
const artOf = (s: object) => (s as { game: { art_url: string | null } }).game.art_url ?? "";
const fileOf = (url: string) => url.split("/").pop() ?? "";
const onDisk = (file: string) =>
  existsSync(join(w.deps.filesDir, "demo", "tournament", "art", file));
const sweep = () => withTenant("demo", () => sweepFiles(w.deps));
const drops = async () =>
  (
    await pool.query<{ kind: string; file: string }>(
      `SELECT kind, file FROM tournament_file_drops ORDER BY file`,
    )
  ).rows;
const later = (ms: number) => {
  w.now = new Date(w.now.getTime() + ms);
};

describe.skipIf(!DATABASE_URL)("game art copies dropped after the commit", () => {
  beforeAll(async () => {
    pool = await freshDatabase();
  });
  afterAll(async () => {
    await pool.end();
  });
  beforeEach(async () => {
    await pool.query(TRUNCATE);
    w = await world(pool);
  });

  test("a copy made for a write that then fails stays recorded, and the sweep drops it once after its grace", async () => {
    const s = await createSession(w, { game: QUAKE });
    const kept = w.reserved;
    expect(await drops()).toEqual([]);
    w.artBytes = await artImage(300, 100);
    const r = await w.call("lead", "PATCH", `/api/tournament/sessions/${s.id}`, {
      game: { ...QUAKE, art: STEAM },
      label: "x".repeat(61),
    });
    expect(r.statusCode).toBe(400);
    // Nothing undone inline: the copy and its bytes wait, recorded, for the sweep.
    const made = await drops();
    expect(made).toHaveLength(1);
    const copy = made[0]?.file ?? "";
    expect(made[0]?.kind).toBe("art");
    expect(onDisk(copy)).toBe(true);
    expect(w.reserved).toBeGreaterThan(kept);
    // Within its grace a write may still keep it.
    expect(await sweep()).toBe(0);
    expect(onDisk(copy)).toBe(true);
    later(PENDING_GRACE_MS + 1);
    expect(await sweep()).toBe(1);
    expect(onDisk(copy)).toBe(false);
    expect(w.reserved).toBe(kept);
    expect(await drops()).toEqual([]);
    // Once: the next upkeep finds nothing to give back again.
    expect(await sweep()).toBe(0);
    expect(w.reserved).toBe(kept);
    expect(onDisk(fileOf(artOf(s)))).toBe(true);
  });

  test("a copy a committed write replaced goes with the sweep, again until tenants answers, once", async () => {
    const s = await createSession(w, { game: QUAKE });
    const old = fileOf(artOf(s));
    w.artBytes = await artImage(300, 100);
    const r = await w.call("lead", "PATCH", `/api/tournament/sessions/${s.id}`, {
      game: { ...QUAKE, art: STEAM },
    });
    expect(r.statusCode).toBe(200);
    const now = fileOf(artOf(sessionOf(r)));
    expect(await drops()).toEqual([{ kind: "art", file: old }]);
    expect(onDisk(old)).toBe(true);
    const both = w.reserved;
    w.files.remove = () =>
      Promise.reject(new KitError("tenants down", { status: 503, code: "tenants_unavailable" }));
    await expect(sweep()).rejects.toThrow("tenants down");
    expect(await drops()).toEqual([{ kind: "art", file: old }]);
    expect(w.reserved).toBe(both);
    Reflect.deleteProperty(w.files, "remove");
    later(60 * 60_000);
    expect(await sweep()).toBe(1);
    expect(onDisk(old)).toBe(false);
    expect(onDisk(now)).toBe(true);
    const settled = w.reserved;
    expect(settled).toBeLessThan(both);
    expect(await sweep()).toBe(0);
    expect(w.reserved).toBe(settled);
  });

  test("a copy kept by its write is no longer recorded to drop", async () => {
    const s = await createSession(w, { game: QUAKE });
    expect(artOf(s)).toMatch(/^\/api\/tournament\/art\//);
    expect(await drops()).toEqual([]);
    later(PENDING_GRACE_MS + 1);
    expect(await sweep()).toBe(0);
    expect(onDisk(fileOf(artOf(s)))).toBe(true);
  });

  test("a copy the sweep dropped before its write kept it leaves the link as the art (#1471)", async () => {
    w.artBytes = await artImage(300, 100);
    // A clone stages every session's copy before its write: a long one outlasts an early copy's grace.
    const files = await withTenant("demo", () =>
      stageArts(w.deps, [{ url: STEAM, before: NO_ART }]),
    );
    later(PENDING_GRACE_MS + 1);
    expect(await sweep()).toBe(1);
    const art = await withTenant("demo", () =>
      w.deps.db.tenant((c) => keepArt(w.deps, c, files, STEAM, NO_ART)),
    );
    expect(art).toEqual({ ...NO_ART, url: STEAM, source: STEAM });
  });
});
