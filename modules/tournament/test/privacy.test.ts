// The hub's privacy page (D16): everything the tournament holds on the caller, and its deletion,
// which keeps points, counts and totals as "Removed player".
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import {
  DATABASE_URL,
  TRUNCATE,
  at,
  createSession,
  freshDatabase,
  json,
  signUp,
  world,
  type World,
} from "./helpers.js";

let pool: pg.Pool;
let w: World;

describe.skipIf(!DATABASE_URL)("export and delete", () => {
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

  test("the export lists the caller's own rows, nobody else's", async () => {
    const done = await createSession(w);
    await signUp(w, done.id, "p1", "p2");
    await w.matches.lock(done.run_id);
    await w.matches.settle(done.run_id);
    const open = await createSession(w, { label: "Later" });
    await signUp(w, open.id, "p1");
    const closed = await createSession(w, {
      label: "Closed",
      starts_at: at(30).toISOString(),
      registration_closes_at: at(-1).toISOString(),
    });
    await w.call("p1", "PUT", `/api/tournament/sessions/${closed.id}/interest/me`, {});
    await w.call("p1", "POST", `/api/tournament/sessions/${closed.id}/join-requests`, {});
    await w.call("lead", "PUT", `/api/tournament/tournaments/${done.tournament_id}/finalists`, {
      user_ids: ["u_p1"],
    });
    const out = json(await w.call("p1", "GET", "/api/tournament/me/export"));
    expect((out.registrations as { session_id: string }[]).map((r) => r.session_id).sort()).toEqual(
      [done.id, open.id].sort(),
    );
    expect(out.interests).toMatchObject([{ session_id: closed.id }]);
    expect(out.join_requests).toMatchObject([{ session_id: closed.id, state: "pending" }]);
    expect(out.results).toMatchObject([{ session_id: done.id, rank: 1, points: 3 }]);
    expect(out.finalists).toMatchObject([{ tournament_id: done.tournament_id, position: 1 }]);
    expect(JSON.stringify(out)).not.toContain("u_p2");
  });

  test("delete: sign-ups to open sessions go; results stay as Removed player with their points", async () => {
    const done = await createSession(w);
    await signUp(w, done.id, "p1", "p2");
    await w.matches.lock(done.run_id);
    await w.matches.settle(done.run_id);
    const open = await createSession(w, { label: "Later" });
    await signUp(w, open.id, "p1", "p3");
    await w.call("p1", "PUT", `/api/tournament/sessions/${open.id}/interest/me`, {});
    expect((await w.call("p1", "DELETE", "/api/tournament/me")).statusCode).toBe(204);
    const out = json(await w.call("p1", "GET", "/api/tournament/me/export"));
    expect(out).toEqual({
      registrations: [],
      interests: [],
      join_requests: [],
      results: [],
      finalists: [],
    });
    const later = json(await w.call(null, "GET", `/api/tournament/sessions/${open.id}`));
    expect((later.session as { registered_count: number }).registered_count).toBe(1);
    expect(w.matches.calls.filter((c) => c.call === "entrants").at(-1)?.body).toEqual([
      { user_id: "u_p3", discord_user_id: "100000000000000003", name: "Player 3" },
    ]);
    const finished = json(await w.call(null, "GET", `/api/tournament/sessions/${done.id}`));
    expect((finished.session as { registered_count: number }).registered_count).toBe(2);
    expect(finished.results).toMatchObject([
      {
        rank: 1,
        name: "Removed player",
        points: 3,
        user_ids: [],
        people: [{ name: "Removed player", user_id: null }],
      },
      { rank: 2, name: "Player 2", points: 2 },
    ]);
    const rows = json(
      await w.call(null, "GET", `/api/tournament/tournaments/${done.tournament_id}/standings`),
    ).standings as { person: { name: string } }[];
    expect(rows.map((r) => r.person.name)).toEqual(["Player 2"]);
    const stored = await pool.query(
      `SELECT count(*)::int AS n FROM tournament_sessions WHERE run::text LIKE '%u_p1"%' OR results::text LIKE '%u_p1"%'`,
    );
    expect(stored.rows[0]).toEqual({ n: 0 });
  });
});
