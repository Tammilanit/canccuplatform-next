/**
 * Moments' status for admin's control center (contracts/moments.md, Status; #744): the moments on
 * air now and when the next scheduled announcement goes out, for the Moments tile.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type pg from "pg";
import { ServiceIdentity } from "@lanstage/kit";
import { addZone } from "../src/store.js";
import { DATABASE_URL, freshDatabase } from "./helpers.js";
import { SERVICE_KEY, appWorld } from "./app.js";
import type { AppWorld } from "./app.js";

describe.skipIf(!DATABASE_URL)("Moments' status for admin", () => {
  let pool: pg.Pool;
  let w: AppWorld;
  beforeAll(async () => {
    pool = await freshDatabase();
    w = await appWorld(pool);
    await w.tx("demo", (c) => addZone(c, "main"));
  });
  afterAll(async () => {
    await w.app.close();
    await pool.end();
  });

  const status = (tenant: string, module: string | null = "admin") =>
    w.app.inject({
      method: "GET",
      url: `/internal/moments/status?tenant_id=${tenant}`,
      headers:
        module === null ? {} : new ServiceIdentity({ module, key: SERVICE_KEY }).headers("moments"),
    });

  it("counts the moments on air and names the next scheduled announcement", async () => {
    expect((await status("demo")).json()).toEqual({ on_air: 0, next_announcement_at: null });
    const hot = await w.app.inject({
      method: "POST",
      url: "/internal/moments/moments?tenant_id=demo",
      headers: {
        ...new ServiceIdentity({ module: "games", key: SERVICE_KEY }).headers("moments"),
        "content-type": "application/json",
      },
      payload: JSON.stringify({ class: "hot_game", template: "hot_game", content: {} }),
    });
    expect(hot.statusCode).toBe(201);
    const at = new Date(w.now.getTime() + 3600_000).toISOString();
    const later = await w.call("crew", "POST", "/api/moments/announcements", {
      title: "Raffle",
      body: "At the stage",
      level: "info",
      when: { mode: "at", at },
    });
    expect(later.statusCode).toBe(201);
    expect((await status("demo")).json()).toEqual({ on_air: 1, next_announcement_at: at });
  });

  it("answers only admin's service identity, and 404 for an event it does not know", async () => {
    const refused = await status("demo", "screen");
    expect(refused.statusCode).toBe(403);
    expect(refused.json<{ error: { code: string } }>().error.code).toBe("service_forbidden");
    expect((await status("demo", null)).statusCode).toBe(401);
    expect((await status("nowhere")).statusCode).toBe(404);
  });
});
