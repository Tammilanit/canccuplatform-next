/**
 * The organiser's times (#1485; contracts/moments.md, Times on the screens) through the API and
 * the pages: each is saved, checked against its range, kept when a save leaves it out, read as its
 * default when stored bad, and changes what plays. The pure parts are times.test.ts; the hype's
 * and the ambient gap's effect are in hype.test.ts and decide.test.ts, the pizza rule's in
 * rules-pizza.test.ts.
 */
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import type pg from "pg";
import { DEFAULT_ORDER } from "../src/arbiter.js";
import type { Event } from "@lanstage/kit";
import { handleTenantEvent } from "../src/consumer.js";
import { addZone } from "../src/store.js";
import { DATABASE_URL, freshDatabase } from "./helpers.js";
import { appWorld, errorOf, idOf, json } from "./app.js";
import type { AppWorld } from "./app.js";
import { event } from "./fixtures.js";

const form = { form: true };
const flat = (body: string) => body.replace(/\s+/g, " ");

describe.skipIf(!DATABASE_URL)("the organiser's times", () => {
  let pool: pg.Pool | undefined;
  let w: AppWorld;
  beforeEach(async () => {
    if (pool !== undefined) {
      await w.app.close();
      await pool.end();
    }
    pool = await freshDatabase();
    w = await appWorld(pool);
    await w.tx("demo", (c) => addZone(c, "main"));
  });
  afterAll(async () => {
    await w.app.close();
    await pool?.end();
  });

  it("carries the event's times, checks them, keeps them when a save leaves them out (#1485)", async () => {
    const order = [...DEFAULT_ORDER];
    const first = json(await w.call("reader", "GET", "/api/moments/priorities"));
    const defaults = {
      updated_seconds: 60,
      all_clear_seconds: 60,
      hype_build_minutes: 60,
      hype_fall_minutes: 20,
    };
    expect(first.times).toEqual(defaults);
    const far = await w.call("admin", "PUT", "/api/moments/priorities", {
      order,
      zones: [],
      times: { hype_build_minutes: 241 },
      revision: 0,
    });
    expect(errorOf(far).message).toBe("How long the hype builds is 5 to 240 min.");
    const ok = await w.call("admin", "PUT", "/api/moments/priorities", {
      order,
      zones: [],
      times: { all_clear_seconds: 300, hype_fall_minutes: 0 },
      revision: 0,
    });
    const saved = { ...defaults, all_clear_seconds: 300, hype_fall_minutes: 0 };
    expect(json(ok).times).toEqual(saved);
    expect(w.audit.at(-1)).toMatchObject({
      action: "moments.priorities.changed",
      changes: { times: { old: defaults, new: saved } },
    });
    const kept = await w.call("admin", "PUT", "/api/moments/priorities", {
      order,
      zones: [],
      revision: 1,
    });
    expect(json(kept).times).toEqual(saved);
    // A bad stored value reads as the default, field by field.
    await w.tx("demo", (c) =>
      c.query(`UPDATE moments_priorities SET times = times || '{"all_clear_seconds": "x"}'`),
    );
    expect(json(await w.call("reader", "GET", "/api/moments/priorities")).times).toEqual({
      ...saved,
      all_clear_seconds: 60,
    });
  });

  it("shows All clear 60 s, or the event's own seconds (#1485)", async () => {
    const order = [...DEFAULT_ORDER];
    const allClear = async () => {
      await w.call("admin", "POST", "/api/moments/emergency", {});
      await w.call("admin", "POST", "/api/moments/emergency/end", { all_clear: true });
      return w.tx("demo", async (c) => {
        const { rows } = await c.query(
          `SELECT ttl_seconds FROM moments WHERE content->>'title' = 'All clear' ORDER BY starts_at DESC LIMIT 1`,
        );
        return rows[0]?.ttl_seconds as number;
      });
    };
    expect(await allClear()).toBe(60);
    await w.call("admin", "PUT", "/api/moments/priorities", {
      order,
      zones: [],
      times: { all_clear_seconds: 300 },
      revision: 0,
    });
    w.now = new Date(w.now.getTime() + 120_000);
    expect(await allClear()).toBe(300);
  });

  it("offers All clear for the event's own seconds on End emergency (#1490)", async () => {
    await w.call("admin", "POST", "/api/moments/emergency", {});
    const offer = async () =>
      /Show "All clear" for (\d+) s/.exec(
        flat((await w.call("admin", "GET", "/on-air")).body),
      )?.[1];
    expect(await offer()).toBe("60");
    await w.call("admin", "PUT", "/api/moments/priorities", {
      order: [...DEFAULT_ORDER],
      zones: [],
      times: { all_clear_seconds: 300 },
      revision: 0,
    });
    expect(await offer()).toBe("300");
  });

  it("keeps the pizza rule's minutes past the estimate, checked, its own only (#1485)", async () => {
    const { rules } = json(await w.call("reader", "GET", "/api/moments/rules")) as unknown as {
      rules: Record<string, unknown>[];
    };
    const pizza = rules.find((r) => r.rule_id === "pizza") ?? {};
    expect(pizza.late_minutes).toBe(15);
    const standings = rules.find((r) => r.rule_id === "standings") ?? {};
    expect(standings).not.toHaveProperty("late_minutes");
    const far = await w.call("admin", "PUT", "/api/moments/rules/pizza", {
      ...pizza,
      late_minutes: 121,
    });
    expect(errorOf(far).message).toBe("`late_minutes` is 0 to 120.");
    const ok = await w.call("admin", "PUT", "/api/moments/rules/pizza", {
      ...pizza,
      late_minutes: 30,
    });
    expect(json(ok)).toMatchObject({ late_minutes: 30, revision: 1 });
    expect(w.audit.at(-1)?.changes).toEqual({ late_minutes: { old: 15, new: 30 } });
    // A save that leaves it out keeps it.
    const rest: Record<string, unknown> = { ...json(ok) };
    delete rest.late_minutes;
    expect(json(await w.call("admin", "PUT", "/api/moments/rules/pizza", rest))).toMatchObject({
      late_minutes: 30,
      revision: 2,
    });
    const other = await w.call("admin", "PUT", "/api/moments/rules/standings", {
      ...standings,
      late_minutes: 5,
    });
    expect(errorOf(other).message).toBe("Only the pizza rule has `late_minutes`.");
  });

  it("shows Updated for the event's own seconds after an edit", async () => {
    const edit = async () => {
      const id = idOf(
        await w.call("crew", "POST", "/api/moments/announcements", {
          title: "Pizza is here",
          body: "At the desk",
          level: "info",
        }),
      );
      const r = await w.call("crew", "PATCH", `/api/moments/announcements/${id}`, {
        title: "Pizza is here",
        body: "Now at the café",
      });
      return (Date.parse(json(r).updated_until as string) - w.now.getTime()) / 1000;
    };
    expect(await edit()).toBe(60);
    await w.call("admin", "PUT", "/api/moments/priorities", {
      order: [...DEFAULT_ORDER],
      zones: [],
      times: { updated_seconds: 180 },
      revision: 0,
    });
    expect(await edit()).toBe(180);
  });

  it("sets the gap between ambient sounds on Limits (#1485)", async () => {
    const before = flat((await w.call("admin", "GET", "/cues/limits")).body);
    expect(before).toMatch(/name="ambient_gap_seconds"[^>]*value="30"/);
    await w.call(
      "admin",
      "POST",
      "/cues/settings",
      {
        enabled: "on",
        volume: "80",
        hourly_budget: "20",
        per_minute: "3",
        per_source_seconds: "10",
        ambient_gap_seconds: "45",
        revision: "0",
        "urgent.enabled": "on",
        "urgent.level": "100",
        "result.enabled": "on",
        "result.level": "80",
        "attention.enabled": "on",
        "attention.level": "80",
        "something_new.enabled": "on",
        "something_new.level": "80",
        "ended.enabled": "on",
        "ended.level": "80",
        "ambient.enabled": "on",
        "ambient.level": "35",
      },
      form,
    );
    const s = json(await w.call("reader", "GET", "/api/moments/sound")).settings as Record<
      string,
      unknown
    >;
    expect(s.ambient_gap_seconds).toBe(45);
    const after = flat((await w.call("admin", "GET", "/cues/limits")).body);
    expect(after).toMatch(/name="ambient_gap_seconds"[^>]*value="45"/);
  });

  it("copies the source's times and airtime with its priorities (#1490)", async () => {
    const saved = json(
      await w.call("admin", "PUT", "/api/moments/priorities", {
        order: [...DEFAULT_ORDER],
        zones: [],
        times: { all_clear_seconds: 300, hype_fall_minutes: 5 },
        airtime: { gap_seconds: 20 },
        revision: 0,
      }),
    );
    expect(saved.times).toMatchObject({ all_clear_seconds: 300, hype_fall_minutes: 5 });
    expect(saved.airtime).toMatchObject({ gap_seconds: 20 });
    const cloned = {
      ...event("tenants.tenant.cloned", {
        source_tenant_id: "demo",
        shift_seconds: 86400,
        actor_user_id: "u_admin",
      }),
      tenant: "two",
    } as Event;
    const deps = { db: w.db, engine: w.engine, flush: () => w.outbox.flush(), now: () => w.now };
    await w.tx("two", () => handleTenantEvent(deps, cloned));
    const two = json(
      await w.call("reader", "GET", "/api/moments/priorities", undefined, { host: "two.test" }),
    );
    expect(two.times).toEqual(saved.times);
    expect(two.airtime).toEqual(saved.airtime);
  });
});
