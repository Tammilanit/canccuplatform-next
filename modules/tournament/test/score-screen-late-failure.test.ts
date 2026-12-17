// A score screen whose save fails after matches registered it (#1255): the file is discarded and
// its bytes given back, so matches must not keep a saved screenshot pointing at it. The crew's
// screenshot is saved in matches only as the write's last step, and discarded there when the
// write fails before it.
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { DATABASE_URL, TRUNCATE, freshDatabase, world } from "./helpers.js";
import type { World } from "./helpers.js";
import { lockedHeat, png, upload } from "./scoring-world.js";

let pool: pg.Pool;
let w: World;

/** Makes every insert of a score screen row fail, as a database error late in the write would. */
async function breakScreenRows(): Promise<void> {
  await pool.query(`CREATE OR REPLACE FUNCTION tournament_test_refuse() RETURNS trigger
    LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'refused by the test'; END $$`);
  await pool.query(`CREATE TRIGGER tournament_test_refuse BEFORE INSERT ON tournament_screens
    FOR EACH ROW EXECUTE FUNCTION tournament_test_refuse()`);
}

const screensLeft = async () =>
  (await readdir(join(w.deps.filesDir, "demo", "tournament", "screens")).catch(() => [])).length;

describe.skipIf(!DATABASE_URL)("a score screen whose save fails late", () => {
  beforeAll(async () => {
    pool = await freshDatabase();
  });
  afterAll(async () => {
    await pool.end();
  });
  beforeEach(async () => {
    await pool.query(`DROP TRIGGER IF EXISTS tournament_test_refuse ON tournament_screens`);
    await pool.query(TRUNCATE);
    w = await world(pool);
  });

  test("the crew's screenshot is discarded in matches, not left saved over a deleted file", async () => {
    const heat = await lockedHeat(w, ["p1", "p2"]);
    await breakScreenRows();
    const up = await upload(w, "mika", `${heat.base}/score-screens`, await png());
    expect(up.statusCode).toBe(500);
    expect(w.matches.screenshots.map((x) => x.state)).toEqual(["discarded"]);
    expect(await screensLeft()).toBe(0);
    expect(w.reserved).toBe(0);
  });

  test("a sound save still saves the crew's screenshot in matches", async () => {
    const heat = await lockedHeat(w, ["p1", "p2"]);
    const up = await upload(w, "mika", `${heat.base}/score-screens`, await png());
    expect(up.statusCode).toBe(201);
    expect(w.matches.screenshots.map((x) => x.state)).toEqual(["saved"]);
    expect(await screensLeft()).toBe(1);
  });
});
