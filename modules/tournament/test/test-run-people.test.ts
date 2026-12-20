// The test run's people (#1041): who admin's dev sign-in is asked for, and how they call the
// routes (their cookie, the event's hostname, an address the event lets crew in from).
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import type pg from "pg";
import { actorFor, addressIn, ok, RouteRefused, stageOf } from "../src/test-run/actor.js";
import { type AdminDev, SIMS, httpAdminDev, mintPeople } from "../src/test-run/people.js";
import { ServiceIdentity, type TenantContext } from "@lanstage/kit";
import {
  DATABASE_URL,
  SERVICE_KEY,
  TENANTS,
  TRUNCATE,
  createSession,
  freshDatabase,
  world,
  type World,
} from "./helpers.js";

function fakeAdmin(asked: Record<string, string>[]): AdminDev {
  return {
    mint: (body) => {
      asked.push(body);
      const id = body.user_id ?? body.existing_user ?? "";
      return Promise.resolve({ user_id: id, name: id, session: `s-${id}` });
    },
    revoke: () => Promise.resolve([]),
  };
}

describe("minting the run's people", () => {
  test("16 simulated players, the Test crew as lead, the PO only with --me", async () => {
    const asked: Record<string, string>[] = [];
    const people = await mintPeople(fakeAdmin(asked), "abc123", "u_po");
    expect(people.sims.map((s) => s.user_id)).toEqual(
      Array.from({ length: SIMS }, (_, i) => `sim-abc123-${i + 1}`),
    );
    expect(asked.filter((b) => b.role === "player")).toHaveLength(SIMS);
    expect(asked).toContainEqual({ run: "abc123", role: "lead", user_id: "test-crew" });
    expect(asked).toContainEqual({ run: "abc123", existing_user: "u_po" });
    expect(people.crew).toBe("s-test-crew");
    expect(people.me?.session).toBe("s-u_po");
    const none = await mintPeople(fakeAdmin([]), "abc123", null);
    expect(none.me).toBeNull();
  });

  test("admin's internal paths, signed as the tournament, never forwarded", async () => {
    const sent: { url: string; headers: Record<string, string> }[] = [];
    const fetchFn = ((url: string, init: RequestInit) => {
      sent.push({ url, headers: init.headers as Record<string, string> });
      return Promise.resolve(
        url.endsWith("/sessions")
          ? Response.json(
              { session: "v", user: { id: "sim-r-1", name: "sim-r-1" } },
              { status: 201 },
            )
          : Response.json({ error: { code: "service_forbidden" } }, { status: 403 }),
      );
    }) as typeof fetch;
    const admin = httpAdminDev(
      "http://admin:8080/",
      new ServiceIdentity({ module: "tournament", key: SERVICE_KEY }),
      fetchFn,
    );
    expect(await admin.mint({ run: "r", role: "player", user_id: "sim-r-1" })).toEqual({
      user_id: "sim-r-1",
      name: "sim-r-1",
      session: "v",
    });
    await expect(admin.revoke("r")).rejects.toThrow("admin_dev_failed: 403 service_forbidden");
    expect(sent.map((s) => s.url)).toEqual([
      "http://admin:8080/internal/admin/dev/sessions",
      "http://admin:8080/internal/admin/dev/runs/r/revoke",
    ]);
    expect(Object.keys(sent[0]?.headers ?? {}).map((h) => h.toLowerCase())).not.toContain(
      "x-forwarded-for",
    );
  });
});

describe("an address inside a network", () => {
  test("the first host address", () => {
    expect(addressIn("10.0.0.0/24")).toBe("10.0.0.1");
    expect(addressIn("100.64.0.0/10")).toBe("100.64.0.1");
    expect(addressIn("fd7a:115c:a1e0::/48")).toBe("fd7a:115c:a1e0::1");
  });

  test("a network of one address (/32, /31, /128) is that address", () => {
    expect(addressIn("192.168.1.10/32")).toBe("192.168.1.10");
    expect(addressIn("192.168.1.10/31")).toBe("192.168.1.10");
    expect(addressIn("fd00::5/128")).toBe("fd00::5");
    expect(addressIn("fd00::/128")).toBe("fd00::");
  });
});

let pool: pg.Pool;
let w: World;

describe.skipIf(!DATABASE_URL)("a person's call", () => {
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

  test("the tournament's routes on the event's hostname, as the person", async () => {
    const s = await createSession(w);
    const stage = stageOf(TENANTS["demo.test"] as TenantContext, w.app, w.matches);
    expect(stage.host).toBe("demo.test");
    expect(stage.from).toBe("10.0.0.1");
    const p1 = actorFor(stage, "p1");
    const a = await p1.call("PUT", `/api/tournament/sessions/${s.id}/registration/me`, {
      registered: true,
    });
    expect(ok(a, "sign up").body.registered).toBe(true);
    const nobody = actorFor(stage, "nobody");
    const refused = await nobody.call("PUT", `/api/tournament/sessions/${s.id}/registration/me`, {
      registered: true,
    });
    expect(() => ok(refused, "sign up")).toThrow(RouteRefused);
    expect(() => ok(refused, "sign up")).toThrow("sign up: 401 not_signed_in");
  });

  test("matches' crew routes through the crew's client, with a fresh key per write", async () => {
    const stage = stageOf(TENANTS["demo.test"] as TenantContext, w.app, w.matches);
    const crew = actorFor(stage, "lead");
    await crew.call("POST", "/api/matches/runs/r1/steps/take_roster", {});
    await crew.call("POST", "/api/matches/runs/r1/steps/take_roster", {});
    const calls = w.matches.crewCalls;
    expect(calls.map((c) => c.path)).toEqual(["r1/steps/take_roster", "r1/steps/take_roster"]);
    expect(calls[0]?.who).toEqual({
      host: "demo.test",
      cookie: "lanstage_session=lead",
      forwardedFor: "10.0.0.1",
    });
    expect(calls[0]?.key).not.toBe(calls[1]?.key);
  });
});
