/**
 * Admin's readiness read (contracts/games.md, For admin; #1602): the reader works, when it is on.
 * Games hears who plays from the bot's counted minutes; with the bot or its "who plays what" feed
 * switched off nothing is asked.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type pg from "pg";
import { ServiceIdentity } from "@lanstage/kit";
import type { TenantContext } from "@lanstage/kit";
import { DATABASE_URL, SERVICE_KEY, TENANTS, TRUNCATE, freshDatabase, world } from "./helpers.js";
import type { World } from "./helpers.js";

const MIN = 60_000;
// The bot's "who plays what" off, or the bot itself: Games' reader is not asked.
const demo = TENANTS["demo.test"] as TenantContext;
TENANTS["nopresence.test"] = { ...demo, tenant_id: "nopresence", flags: { "bot.presence": false } };
TENANTS["nobot.test"] = { ...demo, tenant_id: "nobot", flags: { "bot.enabled": false } };

describe.skipIf(!DATABASE_URL)("admin's readiness read", () => {
  let pool: pg.Pool;
  let w: World;
  beforeAll(async () => {
    pool = await freshDatabase();
  });
  afterAll(async () => {
    await pool.end();
  });
  beforeEach(async () => {
    await pool.query(TRUNCATE);
    w = await world(pool);
    await w.refresh();
  });

  const read = (tenant = "demo", module = "admin") =>
    w.app.inject({
      url: `/internal/games/readiness?tenant_id=${tenant}`,
      headers: new ServiceIdentity({ module, key: SERVICE_KEY }).headers("games"),
    });

  it("is not ready while no minute was ever counted", async () => {
    const res = await read();
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      checks: [
        {
          id: "games.reader",
          name: "who plays what",
          severity: "minor",
          ready: false,
          text: "Games does not hear who plays",
          why: "The bot has counted no players yet, so hot games and the order wait.",
          read_right: "games.catalogue.moderate",
          fix: { href: "/bot/check", label: "Check the bot", right: "bot.connection.read" },
        },
      ],
    });
  });

  it("is ready on a fresh minute, also an empty one, and not once the minutes stop", async () => {
    await w.counted("demo", []);
    expect(res(await read())).toMatchObject({ ready: true });
    w.now = new Date(w.now.getTime() + 6 * MIN);
    expect(res(await read())).toMatchObject({
      ready: false,
      why: "The bot stopped counting players, so hot games and the order wait.",
    });
  });

  it("asks nothing while the bot or its \u201cwho plays what\u201d is off", async () => {
    expect((await read("nopresence")).json()).toEqual({ checks: [] });
    expect((await read("nobot")).json()).toEqual({ checks: [] });
  });

  it("answers admin alone, and only for an event it knows", async () => {
    expect((await read("demo", "screen")).statusCode).toBe(403);
    expect((await read("nowhere")).statusCode).toBe(404);
  });
});

function res(r: { json: () => unknown }): unknown {
  return (r.json() as { checks: unknown[] }).checks[0];
}
