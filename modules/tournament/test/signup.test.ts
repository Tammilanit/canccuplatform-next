// Sign-up, solo and members only (contracts/tournament.md, Sign-up): one tap, the last place,
// "I can't make it", Remind me, Ask to join, latecomers, reopen, delay, cancel and My sessions.
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import {
  DATABASE_URL,
  TRUNCATE,
  at,
  createSession,
  errorCode,
  freshDatabase,
  json,
  sessionOf,
  signUp,
  world,
  type World,
} from "./helpers.js";

let pool: pg.Pool;
let w: World;

const me = (who: string, session: string, registered: boolean) =>
  w.call(who, "PUT", `/api/tournament/sessions/${session}/registration/me`, { registered });
const crewPost = (path: string, body: unknown = {}) =>
  w.call("mika", "POST", `/api/tournament/${path}`, body);

describe.skipIf(!DATABASE_URL)("sign-up", () => {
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

  test("one tap joins, the same tap again answers the same, leaving frees the place", async () => {
    const s = await createSession(w);
    const joined = await me("p1", s.id, true);
    expect(json(joined)).toMatchObject({ registered: true, state: "registered" });
    expect(sessionOf(joined).registered_count).toBe(1);
    expect(sessionOf(await me("p1", s.id, true)).registered_count).toBe(1);
    expect(w.matches.calls.filter((c) => c.call === "entrants").at(-1)?.body).toEqual([
      { user_id: "u_p1", discord_user_id: "100000000000000001", name: "Player 1" },
    ]);
    expect(w.typed("tournament.player.registered")).toHaveLength(1);
    expect(w.typed("tournament.player.registered")[0]?.data).toMatchObject({
      session_id: s.id,
      user_id: "u_p1",
      person: { name: "Player 1" },
      registered_count: 1,
    });
    // `registered` is required (sessions.openapi.yaml): an empty body changes nothing.
    const none = await w.call("p2", "PUT", `/api/tournament/sessions/${s.id}/registration/me`, {});
    expect(none.statusCode).toBe(400);
    expect(errorCode(none)).toBe("invalid_request");
    const left = await me("p1", s.id, false);
    expect(json(left)).toMatchObject({ registered: false, state: null });
    expect(sessionOf(left).registered_count).toBe(0);
    expect(w.typed("tournament.player.unregistered")).toHaveLength(1);
  });

  test("members only: signed out and strangers get a sign-in link, not a place", async () => {
    const s = await createSession(w);
    const out = await me("nobody", s.id, true);
    expect(out.statusCode).toBe(401);
    expect(json(out).error).toMatchObject({ code: "not_signed_in" });
    expect((json(out).error as { sign_in_url: string }).sign_in_url).toMatch(
      /^\/admin\/sign-in\?next=/,
    );
    const stranger = await me("stranger", s.id, true);
    expect(errorCode(stranger)).toBe("not_a_member");
    expect(json(stranger).error).toHaveProperty("sign_in_url");
    expect(
      sessionOf(await w.call(null, "GET", `/api/tournament/sessions/${s.id}`)).registered_count,
    ).toBe(0);
  });

  test("race: two people take the last place at once; one gets it, the other is told", async () => {
    const s = await createSession(w, { places: 2 });
    await signUp(w, s.id, "p1");
    const [a, b] = await Promise.all([me("p2", s.id, true), me("p3", s.id, true)]);
    expect([a.statusCode, b.statusCode].sort()).toEqual([200, 409]);
    expect(errorCode(a.statusCode === 409 ? a : b)).toBe("session_full");
    const read = sessionOf(await w.call(null, "GET", `/api/tournament/sessions/${s.id}`));
    expect(read.registered_count).toBe(2);
    expect(w.typed("tournament.player.registered")).toHaveLength(2);
  });

  test("after the close: no joining; I can't make it asks the crew, who remove the player", async () => {
    const s = await createSession(w, {
      starts_at: at(30).toISOString(),
      registration_closes_at: at(-1).toISOString(),
    });
    expect(s.status).toBe("registration_closed");
    expect(errorCode(await me("p1", s.id, true))).toBe("registration_closed");
    await crewPost(`sessions/${s.id}/players`, { user_id: "u_p1", name: "Player 1" });
    const gave = await me("p1", s.id, false);
    expect(json(gave)).toMatchObject({ registered: true, state: "cant_make_it" });
    expect(sessionOf(gave).registered_count).toBe(1);
    const players = json(await w.call("mika", "GET", `/api/tournament/sessions/${s.id}/players`));
    expect(players.players).toMatchObject([
      { user_id: "u_p1", state: "cant_make_it", added_by: "crew" },
    ]);
    const removed = await w.call("mika", "DELETE", `/api/tournament/sessions/${s.id}/players/u_p1`);
    expect(sessionOf(removed).registered_count).toBe(0);
    expect(w.typed("tournament.player.unregistered")[0]?.data).toMatchObject({ user_id: "u_p1" });
  });

  test("I can't make it, and back, tells the screens: the lobby may have nobody coming (#1253)", async () => {
    const s = await createSession(w, {
      starts_at: at(30).toISOString(),
      registration_closes_at: at(-1).toISOString(),
    });
    await crewPost(`sessions/${s.id}/players`, { user_id: "u_p1", name: "Player 1" });
    const changes = () =>
      w
        .typed("tournament.session.changed")
        .filter((e) => (e.data.changed as string[] | undefined)?.[0] === "registrations");
    await me("p1", s.id, false);
    expect(changes()).toHaveLength(1);
    expect(changes()[0]?.data).toMatchObject({ session: { id: s.id }, actor_user_id: "u_p1" });
    await me("p1", s.id, false);
    expect(changes()).toHaveLength(1);
    await me("p1", s.id, true);
    expect(changes()).toHaveLength(2);
  });

  test("latecomers by the crew until Lock; then the session is locked", async () => {
    const s = await createSession(w);
    await signUp(w, s.id, "p1", "p2");
    const late = await crewPost(`sessions/${s.id}/players`, { user_id: "u_p9", name: "Player 9" });
    expect(sessionOf(late).registered_count).toBe(3);
    expect(
      errorCode(
        await w.call("p1", "POST", `/api/tournament/sessions/${s.id}/players`, {
          user_id: "u_p8",
          name: "Player 8",
        }),
      ),
    ).toBe("missing_right");
    await w.matches.lock(s.run_id);
    const after = await crewPost(`sessions/${s.id}/players`, { user_id: "u_p7", name: "Player 7" });
    expect(errorCode(after)).toBe("session_locked");
    expect(errorCode(await me("p1", s.id, false))).toBe("session_locked");
  });

  test("Ask to join after the close; the crew accepts, the player is in", async () => {
    const s = await createSession(w, {
      starts_at: at(30).toISOString(),
      registration_closes_at: at(-1).toISOString(),
    });
    const ask = await w.call("p4", "POST", `/api/tournament/sessions/${s.id}/join-requests`, {});
    expect(ask.statusCode).toBe(201);
    const request = json(ask).join_request as { id: string; state: string };
    expect(request.state).toBe("pending");
    expect(w.typed("tournament.join_request.created")[0]?.data).toMatchObject({
      session_id: s.id,
      request_id: request.id,
      person: { name: "Player 4" },
    });
    const again = await w.call("p4", "POST", `/api/tournament/sessions/${s.id}/join-requests`, {});
    expect((json(again).join_request as { id: string }).id).toBe(request.id);
    const list = json(
      await w.call("mika", "GET", `/api/tournament/sessions/${s.id}/join-requests`),
    );
    expect(list.join_requests).toMatchObject([
      { id: request.id, name: "Player 4", state: "pending" },
    ]);
    // The decision is required (sessions.openapi.yaml): an empty body is refused, not accepted.
    const empty = await crewPost(`join-requests/${request.id}/decide`, {});
    expect(empty.statusCode).toBe(400);
    expect(errorCode(empty)).toBe("invalid_request");
    const ok = await crewPost(`join-requests/${request.id}/decide`, { decision: "accept" });
    expect(ok.statusCode).toBe(200);
    expect(sessionOf(ok).registered_count).toBe(1);
    const in_ = await w.call("p4", "POST", `/api/tournament/sessions/${s.id}/join-requests`, {});
    expect(errorCode(in_)).toBe("already_registered");
    // A decision is made once: a stale page's Decline cannot undo the Accept.
    const late = await crewPost(`join-requests/${request.id}/decide`, { decision: "decline" });
    expect(late.statusCode).toBe(409);
    expect(errorCode(late)).toBe("request_decided");
    const after = json(
      await w.call("mika", "GET", `/api/tournament/sessions/${s.id}/join-requests`),
    );
    expect(after.join_requests).toMatchObject([{ id: request.id, state: "accepted" }]);
  });

  test("reopen for a while and close again; the reopening is its own event", async () => {
    const s = await createSession(w, {
      starts_at: at(30).toISOString(),
      registration_closes_at: at(-1).toISOString(),
    });
    const open = await crewPost(`sessions/${s.id}/registration/reopen`, { minutes: 15 });
    expect(sessionOf(open)).toMatchObject({
      status: "registration_open",
      registration_reopened_until: at(15).toISOString(),
    });
    expect(w.typed("tournament.registration.reopened")[0]?.data).toMatchObject({
      until: at(15).toISOString(),
    });
    expect((await me("p1", s.id, true)).statusCode).toBe(200);
    const closed = await crewPost(`sessions/${s.id}/registration/close`);
    expect(sessionOf(closed)).toMatchObject({
      status: "registration_closed",
      registration_reopened_until: null,
    });
    expect(w.typed("tournament.registration.closed")).toHaveLength(1);
  });

  test("delay moves this session, or it and the tournament's later ones", async () => {
    const a = await createSession(w);
    const b = await createSession(w, {
      starts_at: at(200).toISOString(),
      registration_closes_at: at(150).toISOString(),
    });
    const one = await crewPost(`sessions/${a.id}/delay`, { minutes: 10, scope: "session" });
    expect(sessionOf(one).starts_at).toBe(at(100).toISOString());
    await crewPost(`sessions/${a.id}/delay`, { minutes: 5, scope: "following" });
    const later = sessionOf(await w.call(null, "GET", `/api/tournament/sessions/${b.id}`));
    expect(later.starts_at).toBe(at(205).toISOString());
    expect(later.registration_closes_at).toBe(at(155).toISOString());
    const changed = w
      .typed("tournament.session.changed")
      .map((e) => (e.data.session as { id: string }).id);
    expect(changed).toEqual([a.id, a.id, b.id]);
  });

  test("cancel: the session and its run; its players are told", async () => {
    const s = await createSession(w);
    await signUp(w, s.id, "p1", "p2");
    const gone = await crewPost(`sessions/${s.id}/cancel`, { reason: "The server is down." });
    expect(sessionOf(gone)).toMatchObject({
      status: "cancelled",
      cancel_reason: "The server is down.",
    });
    expect(w.matches.calls.find((c) => c.call === "cancel")?.run).toBe(s.run_id);
    expect(w.typed("tournament.session.cancelled")[0]?.data).toMatchObject({
      user_ids: ["u_p1", "u_p2"],
    });
    expect(errorCode(await me("p3", s.id, true))).toBe("session_cancelled");
  });

  test("a one-match session without an end lasts its match length, not an hour", async () => {
    const heat = await createSession(w, { label: "Heat", starts_at: at(300).toISOString() });
    const next = await createSession(w, { label: "Next", starts_at: at(330).toISOString() });
    await signUp(w, heat.id, "p1");
    await signUp(w, next.id, "p1");
    const mine = json(await w.call("p1", "GET", "/api/tournament/me/sessions"));
    const rows = (mine.days as { sessions: { overlaps: string[] }[] }[]).flatMap((d) => d.sessions);
    expect(rows.map((x) => x.overlaps)).toEqual([[], []]);
  });

  test("My sessions by day: joined, Remind me, closing soon, overlaps", async () => {
    const a = await createSession(w);
    const b = await createSession(w, { label: "B", starts_at: at(100).toISOString() });
    const next = await createSession(w, {
      label: "Day 2",
      starts_at: at(24 * 60).toISOString(),
      registration_closes_at: at(23 * 60).toISOString(),
    });
    await signUp(w, a.id, "p1");
    await signUp(w, b.id, "p1");
    const remind = await w.call("p1", "PUT", `/api/tournament/sessions/${next.id}/interest/me`, {});
    expect(remind.statusCode).toBe(200);
    w.now = at(35);
    const mine = json(await w.call("p1", "GET", "/api/tournament/me/sessions"));
    const days = mine.days as { date: string; sessions: Record<string, unknown>[] }[];
    expect(days.map((d) => d.date)).toEqual(["2026-10-29", "2026-10-30"]);
    expect(days[0]?.sessions).toMatchObject([
      { session: { id: a.id }, registered: true, closing_soon: true, overlaps: [b.id] },
      { session: { id: b.id }, registered: true, overlaps: [a.id] },
    ]);
    expect(days[1]?.sessions).toMatchObject([
      { session: { id: next.id }, registered: false, interest: true, closing_soon: false },
    ]);
    // A finished session clashes with nothing any more.
    await signUp(w, a.id, "p2");
    await w.matches.lock(a.run_id);
    await w.matches.settle(a.run_id);
    const later = json(await w.call("p1", "GET", "/api/tournament/me/sessions"));
    const today = (later.days as { sessions: { overlaps: string[] }[] }[])[0]?.sessions;
    expect(today?.map((x) => x.overlaps)).toEqual([[], []]);
    const signedOut = await w.call(null, "GET", "/api/tournament/me/sessions");
    expect(signedOut.statusCode).toBe(401);
    await w.call("p1", "DELETE", `/api/tournament/sessions/${next.id}/interest/me`);
    const after = json(await w.call("p1", "GET", "/api/tournament/me/sessions"));
    expect((after.days as { sessions: { interest: boolean }[] }[])[1]?.sessions[0]?.interest).toBe(
      false,
    );
  });
});
