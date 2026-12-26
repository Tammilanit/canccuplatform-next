// A score screen matches never took (#1586): the upkeep drops its file but keeps the row `failed`,
// and its uploader's next page, the hub or the crew scoring page, says so once.
import { withTenant } from "@lanstage/kit";
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { REGISTER_DEADLINE_MS, sweepFiles } from "../src/file-drops.js";
import { DATABASE_URL, TRUNCATE, freshDatabase, world } from "./helpers.js";
import type { World } from "./helpers.js";
import { lockedHeat, png, upload } from "./scoring-world.js";

let pool: pg.Pool;
let w: World;

const NOT_SENT = "Not sent, send it again";
const page = async (who: string, url: string) =>
  (
    await w.app.inject({
      method: "GET",
      url,
      headers: { host: "demo.test", cookie: `lanstage_session=${who}` },
    })
  ).body;

/** A screen sent while matches is down, past its deadline at the upkeep's sweep. */
async function failedScreen(who: string, as: "crew" | "player") {
  const heat = await lockedHeat(w, ["p1", "p2", who]);
  w.matches.crewDown = true;
  const up = await upload(w, who, `${heat.base}/score-screens?as=${as}`, await png());
  if (up.statusCode !== 201) throw new Error(`upload: ${up.body}`);
  w.now = new Date(w.now.getTime() + REGISTER_DEADLINE_MS + 60_000);
  await withTenant("demo", () => sweepFiles(w.deps));
  w.matches.crewDown = false;
  return heat;
}

describe.skipIf(!DATABASE_URL)("a score screen matches never took", () => {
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

  test("the uploader's next hub page says it was not sent, once", async () => {
    const heat = await failedScreen("p3", "player");
    expect(await page("p1", "/")).not.toContain(NOT_SENT);
    const first = await page("p3", "/");
    expect(first).toContain(NOT_SENT);
    expect(first).toContain(heat.s.name);
    expect(await page("p3", "/")).not.toContain(NOT_SENT);
  });

  test("a HEAD request does not use the notice up", async () => {
    await failedScreen("p3", "player");
    const head = await w.app.inject({
      method: "HEAD",
      url: "/",
      headers: { host: "demo.test", cookie: "lanstage_session=p3" },
    });
    expect(head.statusCode).toBe(200);
    expect(await page("p3", "/")).toContain(NOT_SENT);
  });

  test("a page that fails after reading it does not use the notice up", async () => {
    await failedScreen("p3", "player");
    // The hub's list of sessions fails once, after the not-sent read.
    const db = w.deps.db;
    const tenant = db.tenant.bind(db);
    let armed = true;
    w.deps.db = {
      ...db,
      tenant: (fn) =>
        tenant((c) =>
          fn({
            query: (text: string, values?: unknown[]) => {
              if (armed && text.includes("FROM tournament_sessions WHERE status <> 'cancelled'")) {
                armed = false;
                return Promise.reject(new Error("the read failed"));
              }
              return c.query(text, values);
            },
          }),
        ),
    };
    try {
      expect((await w.app.inject({ method: "GET", url: "/", headers: { host: "demo.test", cookie: "lanstage_session=p3" } })).statusCode).toBe(500); // prettier-ignore
    } finally {
      w.deps.db = db;
    }
    expect(armed).toBe(false);
    expect(await page("p3", "/")).toContain(NOT_SENT);
    expect(await page("p3", "/")).not.toContain(NOT_SENT);
  });

  test("a crew uploader hears it on their next crew scoring page", async () => {
    const heat = await failedScreen("mika", "crew");
    const url = `/crew/sessions/${heat.s.id}/score/${heat.match}`;
    expect(await page("sanna", url)).not.toContain(NOT_SENT);
    expect(await page("mika", url)).toContain(NOT_SENT);
    expect(await page("mika", url)).not.toContain(NOT_SENT);
  });
});
