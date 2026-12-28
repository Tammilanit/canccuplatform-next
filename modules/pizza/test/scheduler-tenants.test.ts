/**
 * A tenants module that never answers for one event (#1696): the scheduler asks it for each
 * event's context with no limit of its own, so the kit's limit is what lets it go on with the
 * other events, and their reminders still come.
 */
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { TENANTS_ASK_TIMEOUT_MS, TenantResolver } from "@lanstage/kit";
import { Scheduler } from "../src/scheduler.js";
import {
  DATABASE_URL,
  T0,
  TRUNCATE,
  freshDatabase,
  json,
  open,
  seedPizzerias,
  world,
} from "./helpers.js";
import type { World } from "./helpers.js";

/** Sorts before the demo event, so the scheduler reaches it first. */
const STUCK = "aaa-stuck";

describe.skipIf(!DATABASE_URL)("the scheduler with a stuck tenants module", () => {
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
  });

  it(
    "goes on with the other events once the limit passes",
    async () => {
      const { pz } = await seedPizzerias(w);
      await w.call("crew", "GET", "/api/pizza/orders");
      const id = json(await open(w, "pena", pz)).id as string;
      await w.call("pena", "POST", `/api/pizza/orders/${id}/close`);
      await pool.query(`INSERT INTO pizza_tenants (tenant_id) VALUES ($1)`, [STUCK]);
      // The world's own tenants for every other event; for the stuck one, no answer ever, not
      // even to an abort.
      const real = w.deps.tenants;
      const fetch = async (input: string | URL | Request): Promise<Response> => {
        const url = new URL(input instanceof Request ? input.url : input);
        const tenant = /\/internal\/tenants\/tenants\/(.+)$/.exec(url.pathname)?.[1] ?? "";
        if (tenant === STUCK) return new Promise<Response>(() => undefined);
        const ctx = await real.byId(tenant);
        return ctx === null ? new Response("{}", { status: 404 }) : Response.json(ctx);
      };
      const scheduler = new Scheduler({
        ...w.deps,
        tenants: new TenantResolver({ tenantsUrl: "http://tenants", fetch }),
      });

      w.setNow(new Date(T0.getTime() + 30 * 60_000).toISOString());
      const started = Date.now();
      await scheduler.tick();
      expect(Date.now() - started).toBeLessThan(TENANTS_ASK_TIMEOUT_MS + 3000);
      const reminders = w.events().filter((e) => e.type === "pizza.reminder.triggered");
      expect(reminders.map((e) => e.data.kind)).toEqual(["closed_not_placed"]);
    },
    TENANTS_ASK_TIMEOUT_MS + 15_000,
  );
});
