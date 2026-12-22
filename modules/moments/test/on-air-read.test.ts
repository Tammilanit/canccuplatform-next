/**
 * What runs on an event's screens now, for admin's restart guard (#1304, E8 A; contracts/
 * moments.md, For admin): the emergency and every full-screen takeover, admin only.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type pg from "pg";
import { ServiceIdentity } from "@lanstage/kit";
import { addZone } from "../src/store.js";
import { DATABASE_URL, freshDatabase } from "./helpers.js";
import { SERVICE_KEY, appWorld } from "./app.js";
import type { AppWorld } from "./app.js";

describe.skipIf(!DATABASE_URL)("the on-air read", () => {
  let pool: pg.Pool;
  let w: AppWorld;
  const read = (module = "admin", tenant = "demo") =>
    w.app.inject({
      method: "GET",
      url: `/internal/moments/on-air?tenant_id=${tenant}`,
      headers: new ServiceIdentity({ module, key: SERVICE_KEY }).headers("moments"),
    });

  beforeAll(async () => {
    pool = await freshDatabase();
    w = await appWorld(pool);
    await w.tx("demo", (c) => addZone(c, "main"));
  });
  afterAll(async () => {
    await w.app.close();
    await pool.end();
  });

  it("is empty while nothing holds the full screen, a spotlight in the hero included", async () => {
    await w.call("crew", "POST", "/api/moments/spotlight", { show: "message", title: "Hello" });
    const r = await read();
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({ emergency: null, takeovers: [] });
  });

  it("names a running emergency", async () => {
    expect((await w.call("admin", "POST", "/api/moments/emergency", {})).statusCode).toBe(201);
    expect(r(await read())).toMatchObject({ emergency: { title: "Please leave the hall" } });
    await w.call("admin", "POST", "/api/moments/emergency/end", { all_clear: false });
    expect(r(await read())).toEqual({ emergency: null, takeovers: [] });
  });

  it("names a module's full-screen moment as a takeover", async () => {
    const made = await w.app.inject({
      method: "POST",
      url: "/internal/moments/moments?tenant_id=demo",
      headers: {
        ...new ServiceIdentity({ module: "games", key: SERVICE_KEY }).headers("moments"),
        "content-type": "application/json",
      },
      payload: JSON.stringify({
        class: "storyboard",
        template: "story",
        content: { title: "Opening film" },
        regions: ["full"],
      }),
    });
    expect(made.statusCode).toBe(201);
    expect(r(await read()).takeovers).toEqual([
      { id: made.json<{ id: string }>().id, class: "storyboard", title: "Opening film" },
    ]);
  });

  it("answers admin only, and 404 for an unknown event", async () => {
    expect((await read("screen")).statusCode).toBe(403);
    expect((await read("admin", "nope")).statusCode).toBe(404);
  });
});

type OnAir = { emergency: unknown; takeovers: unknown[] };

function r(res: { json: () => unknown }): OnAir {
  return res.json() as OnAir;
}
