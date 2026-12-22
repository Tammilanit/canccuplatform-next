// The hub's privacy page (D16): everything the tournament holds on the caller, and its deletion,
// which keeps points, counts and totals as "Removed player".
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { nameKey } from "../src/scoring-sheet.js";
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
    // A C collation: Postgres's lower() then leaves non-ASCII capitals as they are (#1021).
    pool = await freshDatabase({ collation: "C" });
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

  test("delete: the caller's name leaves the lobby's roster and the not-in-voice list (#948)", async () => {
    const s = await createSession(w);
    await signUp(w, s.id, "p1", "p2");
    const { rows } = await pool.query(
      `SELECT user_id, name FROM tournament_registrations WHERE session_id = $1 ORDER BY user_id`,
      [s.id],
    );
    const [p1, p2] = rows as [{ user_id: string; name: string }, { user_id: string; name: string }];
    const away = (r: { user_id: string; name: string }) => ({ ...r, team: "Team 1", room: "Team 1", match_id: null, at: "x" }); // prettier-ignore
    await pool.query(
      `UPDATE tournament_sessions SET lobby_roster = $2, not_in_voice = $3 WHERE id = $1`,
      [s.id, JSON.stringify({ captured_at: "x", present: [p1.name], missing: [p2.name] }), JSON.stringify([away(p1), away(p2)])], // prettier-ignore
    );
    await w.call("p2", "DELETE", "/api/tournament/me");
    const after = await pool.query(
      `SELECT lobby_roster, not_in_voice FROM tournament_sessions WHERE id = $1`,
      [s.id],
    );
    const row = after.rows[0] as { lobby_roster: { present: string[]; missing: string[] }; not_in_voice: { user_id: string }[] }; // prettier-ignore
    expect(row.lobby_roster).toMatchObject({ present: [p1.name], missing: [] });
    expect(row.not_in_voice.map((x) => x.user_id)).toEqual([p1.user_id]);
  });

  test("delete: the reveal held for the screens loses the id and the name too (#948)", async () => {
    const s = await createSession(w);
    await signUp(w, s.id, "p1", "p2");
    const p = (id: string, name: string) => ({ user_id: id, discord_user_id: "1", name });
    const reveal = { match_id: "m", at: "x", results: [{ rank: 1, name: "Player 1", team_id: null, people: [p("u_p1", "Player 1")] }], awards: [{ person: p("u_p1", "Player 1") }], moves: [] }; // prettier-ignore
    await pool.query(`UPDATE tournament_sessions SET reveal = $2 WHERE id = $1`, [s.id, JSON.stringify(reveal)]); // prettier-ignore
    await w.call("p1", "DELETE", "/api/tournament/me");
    const { rows } = await pool.query(`SELECT reveal::text AS r FROM tournament_sessions WHERE id = $1`, [s.id]); // prettier-ignore
    const after = (rows[0] as { r: string }).r;
    expect(after).not.toContain("u_p1");
    expect(after).not.toContain("Player 1");
    expect(after).toContain("Removed player");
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
      history: [],
      game_names: [],
      score_screens: [],
      footage: [],
      presence: [],
      crew_actions: [],
    });
    const cached = await pool.query(`SELECT run FROM tournament_sessions WHERE id = $1`, [open.id]);
    expect(JSON.stringify((cached.rows[0] as { run: unknown }).run)).not.toContain(
      "Removed player",
    );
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

  test("delete: a confirmed finalist, a tie-break and a crew member's history rows lose the id and the name", async () => {
    const done = await createSession(w);
    await signUp(w, done.id, "p1", "p2");
    await w.matches.lock(done.run_id);
    await w.matches.settle(done.run_id);
    const base = `/api/tournament/tournaments/${done.tournament_id}`;
    await w.call("lead", "PUT", `${base}/tie-break`, { user_ids: ["u_p1", "u_p2"] });
    await w.call("lead", "PUT", `${base}/finalists`, { user_ids: ["u_p1", "u_p2"] });
    const before = json(await w.call("p1", "GET", "/api/tournament/me/export"));
    expect(before.history).toMatchObject([
      { action: "tie_break.recorded" },
      { action: "finalists.confirmed" },
    ]);
    expect((await w.call("p1", "DELETE", "/api/tournament/me")).statusCode).toBe(204);
    const kept = await pool.query<{ tie: string; data: string }>(
      `SELECT (SELECT tie_break::text FROM tournament_tournaments LIMIT 1) AS tie,
              (SELECT string_agg(data::text, '|') FROM tournament_history) AS data`,
    );
    expect(kept.rows[0]?.tie).toBe('["u_p2"]');
    expect(kept.rows[0]?.data).not.toContain("u_p1");
    const lead = await pool.query(
      `UPDATE tournament_history SET actor_user_id = 'u_p1', actor_name = 'Player 1' WHERE id = (SELECT min(id) FROM tournament_history) RETURNING id`,
    );
    await pool.query(
      `UPDATE tournament_finalists SET confirmed_by_user_id = 'u_p1' WHERE user_id = 'u_p2'`,
    );
    await pool.query(`UPDATE tournament_join_requests SET decided_by_user_id = 'u_p1'`);
    expect(lead.rowCount).toBe(1);
    expect((await w.call("p1", "DELETE", "/api/tournament/me")).statusCode).toBe(204);
    const left = await pool.query(
      `SELECT count(*)::int AS n FROM tournament_history WHERE actor_user_id = 'u_p1' OR actor_name = 'Player 1'`,
    );
    expect(left.rows[0]).toEqual({ n: 0 });
    const by = await pool.query(
      `SELECT count(*)::int AS n FROM tournament_finalists WHERE confirmed_by_user_id = 'u_p1'`,
    );
    expect(by.rows[0]).toEqual({ n: 0 });
  });

  test("delete: matches the caller by id, never by name: a namesake, a team and another game's in-game name stay (#1013)", async () => {
    const mine = await createSession(w);
    const other = await createSession(w, { game: { id: null, name: "Other Game" }, label: "Other" }); // prettier-ignore
    await signUp(w, mine.id, "p1");
    const { rows } = await pool.query(`SELECT tenant_id FROM tournament_sessions WHERE id = $1`, [mine.id]); // prettier-ignore
    const tenant = (rows[0] as { tenant_id: string }).tenant_id;
    await pool.query(
      `INSERT INTO tournament_game_names (tenant_id, user_id, game_key, name, name_key, linked_at)
       VALUES ($1, 'u_p1', 'g_demo', 'Ace', 'ace', now()), ($1, 'u_p9', 'name:other game', 'Ace', 'ace', now())`,
      [tenant],
    );
    const read = { players: [{ name: "Ace", team: null, place: 1, stats: { kills: 3 }, unsure: false }], teams: [] }; // prettier-ignore
    for (const [id, session] of [
      ["sc_mine", mine.id],
      ["sc_other", other.id],
    ])
      await pool.query(
        `INSERT INTO tournament_screens (tenant_id, id, session_id, match_id, file, bytes, content_type, source, uploaded_by_name, state, read, created_at)
         VALUES ($1, $2, $3, $3 || '-m1', 'f.png', 1, 'image/png', 'crew', 'Lead', 'saved', $4, now())`,
        [tenant, id, session, JSON.stringify(read)],
      );
    const p = (id: string, name: string) => ({ user_id: id, discord_user_id: "1", name });
    const answer = { people: [p("u_p1", "Player 1"), p("u_p9", "Player 1")], teams: [{ team_id: "tm_1", name: "Player 1" }], points: { "Player 1": 3 } }; // prettier-ignore
    await pool.query(
      `INSERT INTO tournament_idempotency (tenant_id, caller, key, at, status, body) VALUES ($1, 'user:u_lead', 'k-1', now(), 200, $2)`,
      [tenant, JSON.stringify(answer)],
    );
    expect((await w.call("p1", "DELETE", "/api/tournament/me")).statusCode).toBe(204);
    const kept = await pool.query(`SELECT body FROM tournament_idempotency WHERE key = 'k-1'`);
    expect((kept.rows[0] as { body: unknown }).body).toEqual({
      ...answer,
      people: [
        { user_id: null, discord_user_id: null, name: "Removed player" },
        p("u_p9", "Player 1"),
      ],
    });
    const screens = await pool.query(`SELECT id, read FROM tournament_screens ORDER BY id`);
    expect(
      screens.rows.map((r: { id: string; read: typeof read }) => [r.id, r.read.players[0]?.name]),
    ).toEqual([
      ["sc_mine", "Removed player 1"],
      ["sc_other", "Ace"],
    ]);
  });

  test("delete: an older linked in-game name and a name with a quote or backslash leave the reads (#1013)", async () => {
    const mine = await createSession(w);
    await signUp(w, mine.id, "p1");
    const { rows } = await pool.query(`SELECT tenant_id FROM tournament_sessions WHERE id = $1`, [mine.id]); // prettier-ignore
    const tenant = (rows[0] as { tenant_id: string }).tenant_id;
    const odd = 'Ace\\1 "x"';
    // Only the latest name is in the table; the earlier one lives in match 1's sheet link.
    await pool.query(
      `INSERT INTO tournament_game_names (tenant_id, user_id, game_key, name, name_key, linked_at)
       VALUES ($1, 'u_p1', 'g_demo', $2, $3, now())`,
      [tenant, odd, nameKey(odd)],
    );
    const player = (name: string) => ({ name, team: null, place: 1, stats: {}, unsure: false });
    for (const [id, m, name] of [
      ["sc_1", "m1", "Zephyr_Q4Z"],
      ["sc_2", "m2", odd],
    ] as [string, string, string][])
      await pool.query(
        `INSERT INTO tournament_screens (tenant_id, id, session_id, match_id, file, bytes, content_type, source, uploaded_by_name, state, read, created_at)
         VALUES ($1, $2, $3, $4, 'f.png', 1, 'image/png', 'crew', 'Lead', 'saved', $5, now())`,
        [tenant, id, mine.id, m, JSON.stringify({ players: [player(name)], teams: [] })],
      );
    await pool.query(
      `INSERT INTO tournament_sheets (tenant_id, match_id, session_id, decisions, updated_at)
       VALUES ($1, 'm1', $2, $3, now())`,
      [tenant, mine.id, JSON.stringify({ rows: {}, links: { Zephyr_Q4Z: "u_p1" } })],
    );
    expect((await w.call("p1", "DELETE", "/api/tournament/me")).statusCode).toBe(204);
    const out = await pool.query(`SELECT read FROM tournament_screens ORDER BY id`);
    expect(
      out.rows.map((r: { read: { players: { name: string }[] } }) => r.read.players[0]?.name),
      // Each name of theirs has a number of its own, the event's next, in the names' order. Their
      // sign-up name stands in no match (the session is not locked), so it takes none (#1444).
    ).toEqual(["Removed player 2", "Removed player 1"]);
  });

  test("delete: a saved answer showing an in-game name with non-ASCII capitals loses it, whatever the collation (#1021)", async () => {
    const mine = await createSession(w);
    await signUp(w, mine.id, "p1");
    const { rows } = await pool.query(`SELECT tenant_id FROM tournament_sessions WHERE id = $1`, [mine.id]); // prettier-ignore
    const tenant = (rows[0] as { tenant_id: string }).tenant_id;
    await pool.query(
      `INSERT INTO tournament_game_names (tenant_id, user_id, game_key, name, name_key, linked_at)
       VALUES ($1, 'u_p1', 'g_demo', 'ÄIJÄ', 'äijä', now())`,
      [tenant],
    );
    // Another crew member's answer for the match: the name as the screen showed it, no id.
    const answer = {
      session: { id: mine.id },
      match: { id: `${mine.id}-m1` },
      players: [{ name: "ÄIJÄ", team: null, place: 1, stats: { kills: 3 }, unsure: false }],
    };
    await pool.query(
      `INSERT INTO tournament_idempotency (tenant_id, caller, key, at, status, body) VALUES ($1, 'user:u_lead', 'k-1', now(), 200, $2)`,
      [tenant, JSON.stringify(answer)],
    );
    expect((await w.call("p1", "DELETE", "/api/tournament/me")).statusCode).toBe(204);
    const kept = await pool.query(`SELECT body FROM tournament_idempotency WHERE key = 'k-1'`);
    // Their only name: the sign-up name stands in no match, so it takes no number (#1444).
    expect((kept.rows[0] as { body: typeof answer }).body.players[0]?.name).toBe(
      "Removed player 1",
    );
  });
});
