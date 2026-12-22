// The upkeep's file sweep (#1274, #1416): files that keep failing to drop go to the back of the
// queue, so a full batch of them never keeps a newer due file and its bytes from going.
import { KitError, withTenant } from "@lanstage/kit";
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { sweepFiles } from "../src/file-drops.js";
import { DATABASE_URL, TRUNCATE, freshDatabase, world } from "./helpers.js";
import type { World } from "./helpers.js";

let pool: pg.Pool;
let w: World;

const sweep = () => withTenant("demo", () => sweepFiles(w.deps));
const recorded = async () =>
  (
    await pool.query<{ file: string }>(
      `SELECT file FROM tournament_file_drops WHERE file NOT LIKE 'stuck-%'`,
    )
  ).rows.map((r) => r.file);

describe.skipIf(!DATABASE_URL)("the upkeep's file sweep", () => {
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

  test("a full batch of files that keep failing never keeps a newer due file from going", async () => {
    const at = (minutes: number) => new Date(w.now.getTime() + minutes * 60_000);
    // 200 older files tenants keeps refusing to forget, a whole batch, and one newer file.
    await pool.query(
      `INSERT INTO tournament_file_drops (tenant_id, kind, file, bytes, due_at)
       SELECT 'demo', 'photos', 'stuck-' || n || '.jpg', 1, $1 FROM generate_series(1, 200) AS n`,
      [at(-120)],
    );
    await pool.query(
      `INSERT INTO tournament_file_drops (tenant_id, kind, file, bytes, due_at)
       VALUES ('demo', 'photos', 'fresh.jpg', 1, $1)`,
      [at(-60)],
    );
    const remove = w.files.remove.bind(w.files);
    w.files.remove = (path: string) =>
      path.includes("stuck-")
        ? Promise.reject(new KitError("tenants down", { status: 503, code: "tenants_unavailable" }))
        : remove(path);
    await expect(sweep()).rejects.toThrow("tenants down");
    // The next upkeep, an hour on.
    w.now = at(60);
    await expect(sweep()).rejects.toThrow("tenants down");
    expect(await recorded()).toEqual([]);
  });

  test("a file whose deferral fails too never keeps the next due file from going (#1471)", async () => {
    await pool.query(
      `INSERT INTO tournament_file_drops (tenant_id, kind, file, bytes, due_at)
       VALUES ('demo', 'photos', 'stuck-1.jpg', 1, $1), ('demo', 'photos', 'next.jpg', 1, $2)`,
      [new Date(w.now.getTime() - 120 * 60_000), new Date(w.now.getTime() - 60 * 60_000)],
    );
    const remove = w.files.remove.bind(w.files);
    w.files.remove = (path: string) =>
      path.includes("stuck-")
        ? Promise.reject(new KitError("tenants down", { status: 503, code: "tenants_unavailable" }))
        : remove(path);
    // The database refuses the stuck file's deferral as well.
    const db = w.deps.db;
    const tenant: typeof db.tenant = (fn) =>
      db.tenant((c) =>
        fn({
          ...c,
          query: (sql: string, params?: unknown[]) =>
            sql.includes("SET due_at")
              ? Promise.reject(new Error("deferral refused"))
              : c.query(sql, params),
        } as typeof c),
      );
    const deps = { ...w.deps, db: { ...db, tenant } as typeof db };
    await expect(withTenant("demo", () => sweepFiles(deps))).rejects.toThrow("tenants down");
    expect(await recorded()).toEqual([]);
  });
});
