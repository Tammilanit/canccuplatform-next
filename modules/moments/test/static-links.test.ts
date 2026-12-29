/** Every sheet and script a tab's page links is one /static/:name serves (#1705: Scenes' sheets 404ed). */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type pg from "pg";
import { TABS } from "../src/page-kit.js";
import { DATABASE_URL, freshDatabase } from "./helpers.js";
import { appWorld } from "./app.js";
import type { AppWorld } from "./app.js";

const run = DATABASE_URL ? describe : describe.skip;

run("the tabs' static links", () => {
  let pool: pg.Pool;
  let w: AppWorld;
  beforeAll(async () => {
    pool = await freshDatabase();
    w = await appWorld(pool);
  });
  afterAll(async () => {
    await w.app.close();
    await pool.end();
  });

  it.each(TABS.map(([path]) => path))("serves every file /%s links under static/", async (tab) => {
    const page = await w.call("admin", "GET", `/${tab}`);
    expect(page.statusCode, tab).toBe(200);
    const names = [...page.body.matchAll(/(?:href|src)="\/moments\/static\/([^"?#]+)"/g)].map(
      (m) => m[1] ?? "",
    );
    // Every tab links at least ui.css, its sheets and moments.js: none found means the match broke.
    expect(names.length, tab).toBeGreaterThanOrEqual(3);
    for (const name of new Set(names)) {
      expect((await w.call("admin", "GET", `/static/${name}`)).statusCode, name).toBe(200);
    }
  });
});
