// A champions photo replaced or deleted (#1273): the write records the old file "to drop" in its
// own transaction and answers from the commit; the upkeep's sweep forgets it in tenants, deletes it
// and gives its bytes back after, again until tenants answers. A failed commit keeps the old photo
// and its file; the new file waits as a pending drop and goes with the sweep.
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { KitError, withTenant } from "@lanstage/kit";
import sharp from "sharp";
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { PENDING_GRACE_MS, sweepFiles } from "../src/file-drops.js";
import {
  DATABASE_URL,
  TRUNCATE,
  createSession,
  errorCode,
  freshDatabase,
  json,
  key,
  signUp,
  world,
} from "./helpers.js";
import type { World } from "./helpers.js";

let pool: pg.Pool;
let w: World;
let t: string;

const photo = (colour: string) =>
  sharp({ create: { width: 32, height: 24, channels: 3, background: colour } })
    .jpeg()
    .toBuffer();
const putWinner = async (payload: Buffer) =>
  w.app.inject({
    method: "PUT",
    url: `/api/tournament/tournaments/${t}/photos/winner`,
    headers: {
      host: "demo.test",
      cookie: "lanstage_session=lead",
      "content-type": "image/jpeg",
      "idempotency-key": key(),
    },
    payload,
  });
const winnerUrl = async () => {
  const page = json(await w.call(null, "GET", `/api/tournament/tournaments/${t}/champions`));
  return (page.photos as { slot: string; url: string }[]).find((p) => p.slot === "winner")?.url;
};
const files = async () =>
  (await readdir(join(w.deps.filesDir, "demo", "tournament", "photos")).catch(() => [])).sort();
const heldBytes = async () =>
  Number(
    (await pool.query<{ n: string }>(`SELECT coalesce(sum(bytes), 0) AS n FROM tournament_photos`))
      .rows[0]?.n,
  );
const sweep = () => withTenant("demo", () => sweepFiles(w.deps));
const tenantsDown = () => {
  w.files.remove = () =>
    Promise.reject(new KitError("tenants down", { status: 503, code: "tenants_unavailable" }));
};
const tenantsBack = () => {
  Reflect.deleteProperty(w.files, "remove");
};

describe.skipIf(!DATABASE_URL)("replacing and deleting a champions photo", () => {
  beforeAll(async () => {
    pool = await freshDatabase();
  });
  afterAll(async () => {
    await pool.end();
  });
  beforeEach(async () => {
    await pool.query(`DROP TRIGGER IF EXISTS tournament_test_refuse ON tournament_photos`);
    await pool.query(TRUNCATE);
    w = await world(pool);
    t = (await createSession(w)).tournament_id;
  });

  test("tenants down during a replacement answers the save; the sweep drops the old file once tenants is back", async () => {
    w.files.moves = true;
    expect((await putWinner(await photo("#ff3ddc"))).statusCode).toBe(200);
    expect(await w.files.moveAll()).toBe(1);
    const [old] = [...w.files.bucket.keys()];
    tenantsDown();
    const second = await putWinner(await photo("#3ddcff"));
    expect(second.statusCode).toBe(200);
    expect((await w.call(null, "GET", (await winnerUrl()) ?? "")).statusCode).toBe(200);
    // The upkeep logs the failure and tries again next time.
    await expect(sweep()).rejects.toThrow("tenants down");
    expect([...w.files.bucket.keys()]).toEqual([old]);
    tenantsBack();
    // The next upkeep, an hour on: a file that failed waits until then (#1416).
    w.now = new Date(w.now.getTime() + 60 * 60_000);
    await sweep();
    expect(w.files.forgotten).toEqual([old]);
    expect(w.files.bucket.size).toBe(0);
    expect(w.reserved).toBe(await heldBytes());
    // Done once: a second sweep finds nothing left to drop.
    await sweep();
    expect(w.files.forgotten).toEqual([old]);
    expect(w.reserved).toBe(await heldBytes());
  });

  test("on the platform disk the old file stays through the answer and goes with the sweep", async () => {
    await putWinner(await photo("#ff3ddc"));
    const [old] = await files();
    expect((await putWinner(await photo("#3ddcff"))).statusCode).toBe(200);
    expect(await files()).toHaveLength(2);
    await sweep();
    const left = await files();
    expect(left).toHaveLength(1);
    expect(left).not.toContain(old);
    expect(w.reserved).toBe(await heldBytes());
  });

  test("a failed commit keeps the old photo and its file; the new file goes with the sweep", async () => {
    await putWinner(await photo("#ff3ddc"));
    const url = await winnerUrl();
    const [old] = await files();
    await pool.query(`CREATE OR REPLACE FUNCTION tournament_test_refuse() RETURNS trigger
      LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'refused by the test'; END $$`);
    await pool.query(`CREATE TRIGGER tournament_test_refuse BEFORE INSERT ON tournament_photos
      FOR EACH ROW EXECUTE FUNCTION tournament_test_refuse()`);
    expect((await putWinner(await photo("#3ddcff"))).statusCode).toBe(500);
    expect(await winnerUrl()).toBe(url);
    expect((await w.call(null, "GET", url ?? "")).statusCode).toBe(200);
    // The new file is a write under way until its grace is over, then an orphan to drop.
    await sweep();
    expect(await files()).toHaveLength(2);
    w.now = new Date(w.now.getTime() + PENDING_GRACE_MS + 60_000);
    await sweep();
    expect(await files()).toEqual([old]);
    expect(w.reserved).toBe(await heldBytes());
  });

  test("a delete answers at once; the sweep deletes the file and gives its bytes back", async () => {
    await putWinner(await photo("#ff3ddc"));
    const url = await winnerUrl();
    const del = await w.call("lead", "DELETE", `/api/tournament/tournaments/${t}/photos/winner`);
    expect(del.statusCode).toBe(204);
    expect((await w.call(null, "GET", url ?? "")).statusCode).toBe(404);
    expect(await files()).toHaveLength(1);
    await sweep();
    expect(await files()).toEqual([]);
    expect(w.reserved).toBe(0);
  });

  test("the same person twice in the finalists answers the contract's 400", async () => {
    const s = await createSession(w, { label: "Opener" });
    await signUp(w, s.id, "p1", "p2");
    await w.matches.lock(s.run_id);
    await w.matches.settle(s.run_id);
    const put = await w.call("lead", "PUT", `/api/tournament/tournaments/${t}/finalists`, {
      user_ids: ["u_p1", "u_p1"],
    });
    expect(put.statusCode).toBe(400);
    expect(errorCode(put)).toBe("invalid_request");
  });
});
