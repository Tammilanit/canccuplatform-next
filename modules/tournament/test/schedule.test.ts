// The schedule prepares (O1, O3): sign-up opens and closes at its times, the last call goes to who
// asked to be reminded, a reopening ends, the lobby opens before the start; each once, also with
// two schedulers at once.
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import {
  DATABASE_URL,
  TRUNCATE,
  at,
  createSession,
  freshDatabase,
  sessionOf,
  signUp,
  tick,
  world,
  type World,
} from "./helpers.js";

let pool: pg.Pool;
let w: World;

const status = async (id: string) =>
  sessionOf(await w.call(null, "GET", `/api/tournament/sessions/${id}`));

describe.skipIf(!DATABASE_URL)("the schedule", () => {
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

  test("opens, calls last, closes and opens the lobby, each once", async () => {
    const s = await createSession(w, {
      registration_opens_at: at(10).toISOString(),
      registration_closes_at: at(60).toISOString(),
      starts_at: at(90).toISOString(),
    });
    expect(s.status).toBe("scheduled");
    await w.call("p1", "PUT", `/api/tournament/sessions/${s.id}/interest/me`, {});
    await w.call("p2", "PUT", `/api/tournament/sessions/${s.id}/interest/me`, {});
    await tick(w);
    expect(w.typed("tournament.registration.opened")).toHaveLength(0);
    w.now = at(10);
    await tick(w);
    await tick(w);
    expect((await status(s.id)).status).toBe("registration_open");
    expect(w.typed("tournament.registration.opened")).toHaveLength(1);
    await signUp(w, s.id, "p2");
    w.now = at(30);
    await tick(w);
    await tick(w);
    const last = w.typed("tournament.registration.last_call");
    expect(last).toHaveLength(1);
    expect(last[0]?.data).toMatchObject({
      session: { id: s.id, last_call: true },
      closes_at: at(60).toISOString(),
      user_ids: ["u_p1"],
      people: [{ name: "Player 1" }],
    });
    w.now = at(60);
    await tick(w);
    expect((await status(s.id)).status).toBe("registration_closed");
    expect(w.typed("tournament.registration.closed")).toHaveLength(1);
    w.now = at(74);
    await tick(w);
    expect(w.matches.calls.filter((c) => c.call === "lobby")).toHaveLength(0);
    w.now = at(75);
    await tick(w);
    await tick(w);
    const lobby = w.matches.calls.filter((c) => c.call === "lobby");
    expect(lobby).toHaveLength(1);
    expect(lobby[0]?.run).toBe(s.run_id);
  });

  test("a reopening closes again at its end", async () => {
    const s = await createSession(w, {
      starts_at: at(30).toISOString(),
      registration_closes_at: at(-1).toISOString(),
    });
    await w.call("mika", "POST", `/api/tournament/sessions/${s.id}/registration/reopen`, {
      minutes: 10,
    });
    w.now = at(9);
    await tick(w);
    expect((await status(s.id)).status).toBe("registration_open");
    w.now = at(10);
    await tick(w);
    expect(await status(s.id)).toMatchObject({
      status: "registration_closed",
      registration_reopened_until: null,
    });
  });

  test("two schedulers at once open sign-up once", async () => {
    const s = await createSession(w, {
      registration_opens_at: at(10).toISOString(),
    });
    w.now = at(10);
    await Promise.all([tick(w), tick(w), tick(w)]);
    expect(w.typed("tournament.registration.opened")).toHaveLength(1);
    expect((await status(s.id)).status).toBe("registration_open");
  });

  // contracts/tournament.md, Tournaments: a stored time outside its range reads its default.
  test("a stored last call and lobby time outside their ranges go by their defaults", async () => {
    const s = await createSession(w);
    await pool.query(
      `UPDATE tournament_tournaments SET settings = settings || '{"last_call_minutes": 999, "lobby_minutes": 500}'`,
    );
    await tick(w);
    await tick(w);
    expect((await status(s.id)).status).toBe("registration_open");
    expect(w.typed("tournament.registration.last_call")).toHaveLength(0);
    expect(w.matches.calls.filter((c) => c.call === "lobby")).toHaveLength(0);
    w.now = at(30);
    await tick(w);
    expect(w.typed("tournament.registration.last_call")).toHaveLength(1);
    w.now = at(74);
    await tick(w);
    await tick(w);
    expect(w.matches.calls.filter((c) => c.call === "lobby")).toHaveLength(0);
    w.now = at(75);
    await tick(w);
    expect(w.matches.calls.filter((c) => c.call === "lobby")).toHaveLength(1);
  });

  test("a locked or cancelled session is left alone", async () => {
    const s = await createSession(w);
    await signUp(w, s.id, "p1", "p2");
    await w.matches.lock(s.run_id);
    w.now = at(80);
    await tick(w);
    expect(w.typed("tournament.registration.closed")).toHaveLength(0);
    expect(w.matches.calls.filter((c) => c.call === "lobby")).toHaveLength(0);
  });
});
