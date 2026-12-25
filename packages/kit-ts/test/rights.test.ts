import { describe, expect, it } from "vitest";
import {
  AdminUnavailable,
  MissingRight,
  NotSignedIn,
  RightsChecker,
  sessionIdFromCookie,
  withTenant,
} from "../src/index.js";
import type { Event } from "../src/index.js";
import { FakeAdmin, jsonResponse, sessionBody } from "./helpers.js";

const NOW = Date.parse("2026-01-01T12:00:00Z");

function setup(): { admin: FakeAdmin; clock: { t: number }; checker: RightsChecker } {
  const admin = new FakeAdmin();
  const clock = { t: NOW };
  return { admin, clock, checker: new RightsChecker(admin.client(), { now: () => clock.t }) };
}

const rightsChanged = (userId: string): Event => ({
  id: "r1",
  type: "admin.rights.changed",
  version: 1,
  time: "2026-01-01T12:00:00Z",
  source: "admin",
  data: { user_id: userId, rights: [], actor_user_id: "u0" },
});

async function rejection(p: Promise<unknown>): Promise<unknown> {
  return p.then(
    () => undefined,
    (e: unknown) => e,
  );
}

describe("rights check", () => {
  it("parses the cookie header", () => {
    expect(sessionIdFromCookie("a=1; lanstage_session=abc; b=2")).toBe("abc");
    expect(sessionIdFromCookie("lanstage_session_x=abc")).toBeUndefined();
    expect(sessionIdFromCookie(undefined)).toBeUndefined();
  });

  it("allows and forwards only the session cookie", async () => {
    const { admin, checker } = setup();
    admin.answer = () => jsonResponse(200, sessionBody(["screen.slides.edit"]));
    const session = await checker.check("theme=dark; lanstage_session=s1", "screen.slides.edit");
    expect(session.userId).toBe("u1");
    expect(admin.requests).toMatchObject([
      { method: "GET", path: "/api/admin/session", cookie: "lanstage_session=s1", body: undefined },
    ]);
  });

  it("answers 401 without a cookie and without calling admin", async () => {
    const { admin, checker } = setup();
    const err = await rejection(checker.check("theme=dark", "screen.slides.edit"));
    expect(err).toBeInstanceOf(NotSignedIn);
    expect([(err as NotSignedIn).status, (err as NotSignedIn).code]).toEqual([
      401,
      "not_signed_in",
    ]);
    expect(admin.requests).toHaveLength(0);
  });

  it("does not cache admin's 401", async () => {
    const { admin, checker } = setup();
    admin.answer = () => jsonResponse(401, { error: { code: "not_signed_in", message: "x" } });
    for (let i = 0; i < 2; i++) {
      expect(await rejection(checker.check("lanstage_session=gone", "a.b"))).toBeInstanceOf(
        NotSignedIn,
      );
    }
    expect(admin.requests).toHaveLength(2);
  });

  it("answers 403 missing_right", async () => {
    const { admin, checker } = setup();
    admin.answer = () => jsonResponse(200, sessionBody(["screen.slides.view"]));
    const err = await rejection(checker.check("lanstage_session=s1", "screen.slides.edit"));
    expect(err).toBeInstanceOf(MissingRight);
    expect([(err as MissingRight).status, (err as MissingRight).code]).toEqual([
      403,
      "missing_right",
    ]);
  });

  it("caches for at most 30 seconds", async () => {
    const { admin, clock, checker } = setup();
    admin.answer = () => jsonResponse(200, sessionBody(["a.b"]));
    await checker.check("lanstage_session=s1", "a.b");
    clock.t += 29_900;
    await checker.check("lanstage_session=s1", "a.b");
    expect(admin.requests).toHaveLength(1);
    clock.t += 200;
    await checker.check("lanstage_session=s1", "a.b");
    expect(admin.requests).toHaveLength(2);
  });

  it("never caches past the session's expiry", async () => {
    const { admin, clock, checker } = setup();
    admin.answer = () => jsonResponse(200, sessionBody(["a.b"], "2026-01-01T12:00:05Z"));
    await checker.check("lanstage_session=s1", "a.b");
    clock.t += 6000;
    await checker.check("lanstage_session=s1", "a.b");
    expect(admin.requests).toHaveLength(2);
  });

  it("drops a user's entries on admin.rights.changed", async () => {
    const { admin, checker } = setup();
    admin.answer = () => jsonResponse(200, sessionBody(["a.b"]));
    await checker.check("lanstage_session=s1", "a.b");
    await checker.check("lanstage_session=s2", "a.b");
    checker.handleEvent(rightsChanged("someone_else"));
    await checker.check("lanstage_session=s1", "a.b");
    expect(admin.requests).toHaveLength(2);
    admin.answer = () => jsonResponse(200, sessionBody([]));
    checker.handleEvent(rightsChanged("u1"));
    for (const sid of ["s1", "s2"]) {
      expect(await rejection(checker.check(`lanstage_session=${sid}`, "a.b"))).toBeInstanceOf(
        MissingRight,
      );
    }
    expect(admin.requests).toHaveLength(4);
  });

  it("answers 503 admin_unavailable when admin is down", async () => {
    const { admin, checker } = setup();
    admin.answer = () => Promise.reject(new TypeError("fetch failed"));
    const err = await rejection(checker.check("lanstage_session=s1", "a.b"));
    expect(err).toBeInstanceOf(AdminUnavailable);
    expect([(err as AdminUnavailable).status, (err as AdminUnavailable).code]).toEqual([
      503,
      "admin_unavailable",
    ]);
    admin.answer = () => new Response("", { status: 502 });
    expect(await rejection(checker.check("lanstage_session=s1", "a.b"))).toBeInstanceOf(
      AdminUnavailable,
    );
  });
});

describe("requireSuperadmin", () => {
  const superadminBody = (superadmin: unknown): unknown => ({
    ...(sessionBody([]) as object),
    superadmin,
  });

  it("answers 401 without a session, without calling admin", async () => {
    const { admin, checker } = setup();
    const err = await rejection(checker.requireSuperadmin("theme=dark"));
    expect(err).toBeInstanceOf(NotSignedIn);
    expect(admin.requests).toHaveLength(0);
  });

  // Admin answers false for a superadmin without two-factor and for a session bound to a
  // tenant (contracts/admin.md, Session and rights); the kit sees only the flag.
  it.each([
    ["without two-factor", false],
    ["bound to a tenant", false],
    ["from an admin without the field", undefined],
    ["with a value that is not true", "true"],
  ])("answers 403 missing_right for a session %s", async (_, flag) => {
    const { admin, checker } = setup();
    admin.answer = () =>
      jsonResponse(200, flag === undefined ? sessionBody(["a.b"]) : superadminBody(flag));
    const err = await rejection(checker.requireSuperadmin("lanstage_session=s1"));
    expect(err).toBeInstanceOf(MissingRight);
    expect([(err as MissingRight).status, (err as MissingRight).code]).toEqual([
      403,
      "missing_right",
    ]);
  });

  it("returns the session of a superadmin", async () => {
    const { admin, checker } = setup();
    admin.answer = () => jsonResponse(200, superadminBody(true));
    const session = await checker.requireSuperadmin("lanstage_session=s1");
    expect([session.userId, session.superadmin]).toEqual(["u1", true]);
    expect((await checker.session("lanstage_session=s1")).superadmin).toBe(true);
    expect(admin.requests).toHaveLength(1);
  });
});

// Admin says `superadmin` only for a session bound to the platform (contracts/admin.md), so on a
// tenant's hostname such a session is a cookie carried over from the superadmin hostname (#1301).
describe("a platform session in a tenant's scope", () => {
  it("is no session there, also from the cache", async () => {
    const { admin, checker } = setup();
    admin.answer = () =>
      jsonResponse(200, { ...(sessionBody(["a.b"]) as object), superadmin: true });
    expect((await checker.session("lanstage_session=s1")).superadmin).toBe(true);
    for (const call of [
      () => checker.session("lanstage_session=s1"),
      () => checker.check("lanstage_session=s1", "a.b"),
      () => checker.requireSuperadmin("lanstage_session=s1"),
    ]) {
      expect(await rejection(withTenant("demo", call))).toBeInstanceOf(NotSignedIn);
    }
    admin.answer = () => jsonResponse(200, sessionBody(["a.b"]));
    const session = await withTenant("demo", () => checker.check("lanstage_session=s2", "a.b"));
    expect(session.userId).toBe("u1");
  });
});

describe("the person's look (#1600)", () => {
  const withLook = (look: unknown): unknown => ({
    ...(sessionBody(["a.b"]) as object),
    look,
  });

  it("carries the session's look, and none for a missing or unknown one", async () => {
    for (const [given, seen] of [
      ["light", "light"],
      ["contrast", "contrast"],
      ["device", "device"],
      [null, null],
      [undefined, null],
      ["sepia", null],
      [7, null],
    ] as const) {
      const { admin, checker } = setup();
      admin.answer = () => jsonResponse(200, withLook(given));
      expect((await checker.session("lanstage_session=s1")).look, String(given)).toBe(seen);
    }
  });

  it("drops the person's cached sessions on admin.look.changed, so the next page has it", async () => {
    const { admin, checker } = setup();
    admin.answer = () => jsonResponse(200, withLook("dark"));
    await checker.session("lanstage_session=s1");
    admin.answer = () => jsonResponse(200, withLook("light"));
    expect((await checker.session("lanstage_session=s1")).look).toBe("dark");
    checker.handleEvent({ ...rightsChanged("u1"), type: "admin.look.changed", data: { user_id: "u1", look: "light" } }); // prettier-ignore
    expect((await checker.session("lanstage_session=s1")).look).toBe("light");
    expect(admin.requests).toHaveLength(2);
  });
});
