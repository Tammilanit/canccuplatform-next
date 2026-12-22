/**
 * Moments switched off for an event (`moments.enabled`, #745; contracts/moments.md, Feature flags):
 * its pages answer "not at this event" but the emergency page and API stay open, modules' requests
 * are refused, admin's reads still answer, and switched on again everything is as it was.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import type pg from "pg";
import { ServiceIdentity } from "@lanstage/kit";
import { addZone } from "../src/store.js";
import { DATABASE_URL, freshDatabase } from "./helpers.js";
import { SERVICE_KEY, appWorld } from "./app.js";
import type { AppWorld } from "./app.js";

const OFF = "off.test";
const host = { host: OFF };
const form = { host: OFF, form: true };
const PAGES = [
  "/",
  "/on-air",
  "/spotlight",
  "/priorities",
  "/history",
  "/scenes",
  "/storyboards",
  "/cues",
  "/cues/new",
  "/announce",
];

describe.skipIf(!DATABASE_URL)("Moments switched off for the event", () => {
  let pool: pg.Pool;
  let w: AppWorld;
  beforeAll(async () => {
    pool = await freshDatabase();
    w = await appWorld(pool);
    await w.tx("off", (c) => addZone(c, "main"));
  });
  afterEach(() => {
    w.setFlags(OFF, { "moments.enabled": false });
  });
  afterAll(async () => {
    await w.app.close();
    await pool.end();
  });

  const internal = (method: "GET" | "POST", url: string, module: string, body?: unknown) =>
    w.app.inject({
      method,
      url,
      headers: {
        ...new ServiceIdentity({ module, key: SERVICE_KEY }).headers("moments"),
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined ? {} : { payload: JSON.stringify(body) }),
    });

  it("answers every Moments page with not at this event, and still serves its look", async () => {
    for (const path of PAGES) {
      const r = await w.call("admin", "GET", path, undefined, host);
      expect(r.statusCode, path).toBe(404);
      expect(r.body, path).toContain("Moments is not at this event");
    }
    const post = await w.call("admin", "POST", "/spotlight", { template: "title_card" }, form);
    expect(post.statusCode).toBe(404);
    expect(w.events("off")).toHaveLength(0);
    expect((await w.call("admin", "GET", "/static/moments.js", undefined, host)).statusCode).toBe(
      200,
    );
    // The same pages on an event with Moments on are untouched.
    expect((await w.call("admin", "GET", "/priorities")).statusCode).toBe(200);
  });

  it("points whoever may start an emergency to the emergency page, and nobody else", async () => {
    const admin = await w.call("admin", "GET", "/on-air", undefined, host);
    expect(admin.body).toContain('href="/moments/emergency"');
    const reader = await w.call("reader", "GET", "/on-air", undefined, host);
    expect(reader.statusCode).toBe(404);
    expect(reader.body).not.toContain('href="/moments/emergency"');
  });

  it("keeps the emergency page and its actions working, so an emergency still reaches the screens", async () => {
    const page = await w.call("admin", "GET", "/emergency", undefined, host);
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain("Press and hold 2 s");
    expect((await w.call("reader", "GET", "/emergency", undefined, host)).statusCode).not.toBe(200);

    const go = await w.call(
      "admin",
      "POST",
      "/emergency",
      { idempotency_key: "emergency-off-1", held: "yes" },
      form,
    );
    expect(go.statusCode).toBe(303);
    expect(go.headers.location).toMatch(/^\/moments\/emergency\?done=/);
    expect(w.events("off").map((e) => e.data.override)).toContainEqual(
      expect.objectContaining({ rank: 100 }),
    );
    const on = await w.call("admin", "GET", "/emergency", undefined, host);
    expect(on.body).toContain("End emergency");
    // The admin's restart guard and the control centre's tile still read the event.
    const read = await internal("GET", "/internal/moments/on-air?tenant_id=off", "admin");
    expect(read.statusCode).toBe(200);
    expect(read.json()).toMatchObject({ emergency: { title: "Please leave the hall" } });
    const status = await internal("GET", "/internal/moments/status?tenant_id=off", "admin");
    expect(status.json()).toMatchObject({ on_air: 1 });

    const end = await w.call(
      "admin",
      "POST",
      "/emergency/end",
      { idempotency_key: "emergency-off-2", all_clear: "false" },
      form,
    );
    expect(end.statusCode).toBe(303);
    expect(end.headers.location).toMatch(/^\/moments\/emergency\?done=/);
    expect(
      (await internal("GET", "/internal/moments/on-air?tenant_id=off", "admin")).json(),
    ).toMatchObject({ emergency: null });

    // The API itself, as the page script or a phone sends it.
    const api = await w.call("admin", "POST", "/api/moments/emergency", {}, host);
    expect(api.statusCode).toBe(201);
    expect(
      (await w.call("admin", "POST", "/api/moments/emergency/end", { all_clear: false }, host))
        .statusCode,
    ).toBe(200);
  });

  it("sends the all-clear the crew asks for when ending an emergency, as the emergency's own", async () => {
    const go = { idempotency_key: "emergency-off-3", held: "yes" };
    expect((await w.call("admin", "POST", "/emergency", go, form)).statusCode).toBe(303);
    const end = await w.call(
      "admin",
      "POST",
      "/emergency/end",
      { idempotency_key: "emergency-off-4", all_clear: "true" },
      form,
    );
    expect(end.statusCode).toBe(303);
    // Screen keeps it while Moments is off by its origin (contracts/screen.md, Feature flags).
    const clear = w
      .events("off")
      .map(
        (e) => e.data.override as { origin?: string; content: Record<string, unknown> } | undefined,
      )
      .find((o) => o?.content.title === "All clear");
    expect(clear?.origin).toBe("emergency");
    expect(clear?.content.level).toBe("info");
  });

  it("refuses a module's moment with 409 feature_off, and takes it again when on", async () => {
    const hot = { class: "hot_game", template: "hot_game", content: { title: "Demo Game" } };
    const off = await internal("POST", "/internal/moments/moments?tenant_id=off", "games", hot);
    expect(off.statusCode).toBe(409);
    expect(off.json<{ error: { code: string } }>().error.code).toBe("feature_off");
    w.setFlags(OFF, { "moments.enabled": true });
    const on = await internal("POST", "/internal/moments/moments?tenant_id=off", "games", hot);
    expect(on.statusCode).toBe(201);
  });

  it("opens every page again when switched on, and with no flag saved", async () => {
    w.setFlags(OFF, { "moments.enabled": true });
    for (const path of ["/on-air", "/priorities", "/history", "/announce"]) {
      const r = await w.call("admin", "GET", path, undefined, host);
      expect(r.statusCode, path).toBe(200);
      expect(r.body, path).not.toContain("Moments is not at this event");
    }
    w.setFlags(OFF, {});
    expect((await w.call("admin", "GET", "/history", undefined, host)).statusCode).toBe(200);
  });
});
