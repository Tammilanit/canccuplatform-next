// The pages (contracts/tournament.md, The crew page; My sessions): the game master's timeline and
// its buttons, the knobs, the team maker, the set-up with its preview, the standings, the hub's
// My sessions with one tap and the champions.
import { pageProblems } from "@lanstage/ui";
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
  world,
  type World,
} from "./helpers.js";

let pool: pg.Pool;
let w: World;

const page = (who: string | null, url: string) =>
  w.app.inject({
    method: "GET",
    url,
    headers: { host: "demo.test", ...(who === null ? {} : { cookie: `lanstage_session=${who}` }) },
  });
const post = (who: string | null, url: string, fields: Record<string, string | string[]>) => {
  const body = new URLSearchParams();
  const all: Record<string, string | string[]> = {
    idempotency_key: `form-${String(Math.random()).slice(2, 12)}`,
    ...fields,
  };
  for (const [k, v] of Object.entries(all))
    for (const x of typeof v === "string" ? [v] : v) body.append(k, x);
  return w.app.inject({
    method: "POST",
    url,
    headers: {
      host: "demo.test",
      "content-type": "application/x-www-form-urlencoded",
      ...(who === null ? {} : { cookie: `lanstage_session=${who}` }),
    },
    payload: body.toString(),
  });
};

describe.skipIf(!DATABASE_URL)("the pages", () => {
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

  test("the crew page: the session as a timeline, each step with its button", async () => {
    const s = await createSession(w, { label: "5v5", mode: "team_best_of_n", team_size: 2 });
    await signUp(w, s.id, "p1", "p2");
    const r = await page("mika", `/crew/sessions/${s.id}`);
    expect(r.statusCode).toBe(200);
    for (const text of [
      "Sign-up",
      "Lobby opens",
      "Move to lobby",
      "Take the roster",
      "Make the teams",
      "Announce the teams",
      "Lock and start",
      "Score ready",
      "Run this session",
      "Open the team maker",
      "Player 1",
    ])
      expect(r.body).toContain(text);
    expect(pageProblems(r.body)).toEqual([]);
    const list = await page("mika", "/crew");
    expect(list.body).toContain("Demo Game 5v5");
    expect(pageProblems(list.body)).toEqual([]);
    expect((await page("p1", `/crew/sessions/${s.id}`)).statusCode).toBe(403);
    const out = await page(null, `/crew/sessions/${s.id}`);
    expect(out.statusCode).toBe(303);
    expect(out.headers.location).toMatch(/^\/admin\/sign-in\?next=/);
  });

  // contracts/tournament.md, Tournaments: a stored time outside its range reads its default, so
  // the pages say the lobby opens when the schedule opens it (schedule.test.ts).
  test("the crew pages give a stored lobby time outside its range as its default", async () => {
    const s = await createSession(w);
    await pool.query(`UPDATE tournament_sessions SET status = 'registration_closed'`);
    const times = async () => [
      /By the schedule at ([^<]+)</.exec((await page("mika", `/crew/sessions/${s.id}`)).body)?.[1],
      /the lobby opens ([^<]+)</.exec((await page("mika", "/crew")).body)?.[1],
    ];
    const defaults = await times();
    expect(defaults.every((t) => t !== undefined)).toBe(true);
    await pool.query(
      `UPDATE tournament_tournaments SET settings = settings || '{"lobby_minutes": 500}'`,
    );
    expect(await times()).toEqual(defaults);
    for (const url of [`/crew/sessions/${s.id}/edit`, "/crew/new"])
      expect((await page("lead", url)).body).toContain("The lobby opens 15 min before the start");
  });

  test("a run's button goes to matches as the person, with the form's own key", async () => {
    const s = await createSession(w);
    const r = await post("mika", `/crew/sessions/${s.id}`, {
      op: "step",
      step: "move_to_lobby",
      idempotency_key: "form-key-0001",
    });
    expect(r.statusCode).toBe(303);
    expect(r.headers.location).toBe(`/tournament/crew/sessions/${s.id}?done=Done.`);
    expect(w.matches.crewCalls[0]).toMatchObject({
      method: "POST",
      path: `${s.run_id}/steps/move_to_lobby`,
      key: "form-key-0001",
      who: { host: "demo.test", cookie: "lanstage_session=mika" },
    });
    const team = await post("mika", `/crew/sessions/${s.id}`, { op: "build", how: "random" });
    expect(team.headers.location).toBe(
      `/tournament/crew/sessions/${s.id}/teams?how=random&done=Teams%20made.`,
    );
    w.matches.crewAnswer = {
      status: 409,
      body: { error: { code: "runner_elsewhere", message: "Run by Sanna." } },
    };
    const refused = await post("mika", `/crew/sessions/${s.id}`, {
      op: "step",
      step: "take_roster",
    });
    expect(refused.headers.location).toContain("error=Run%20by%20Sanna.");
    const odd = await post("mika", `/crew/sessions/${s.id}`, { op: "drop_table" });
    expect(odd.statusCode).toBe(400);
    expect(w.matches.crewCalls).toHaveLength(3);
  });

  test("the knobs go through the API; a silent bot shows the manual path", async () => {
    const s = await createSession(w);
    await post("mika", `/crew/sessions/${s.id}/delay`, { minutes: "10", scope: "session" });
    expect(sessionOf(await w.call(null, "GET", `/api/tournament/sessions/${s.id}`)).starts_at).toBe(
      at(100).toISOString(),
    );
    const run = w.matches.runs.get(s.run_id);
    run?.requests.push({
      id: "rq_1",
      kind: "moves",
      match_id: null,
      state: "sent",
      sent_at: at(-5).toISOString(),
    });
    const r = await page("mika", `/crew/sessions/${s.id}`);
    expect(r.body).toContain("The bot has not answered");
    expect(r.body).toContain("Ask the bot again");
    expect(r.body).toContain("Mark the roster by hand");
  });

  test("a bracket's matches side by side, each with its runner and its result", async () => {
    const s = await createSession(w, { template: "single_elimination" });
    await signUp(w, s.id, "p1", "p2", "p3", "p4");
    await w.matches.lock(s.run_id, true);
    const r = await page("mika", `/crew/sessions/${s.id}`);
    expect(r.body).toContain("Round 1 · Match 1");
    expect(r.body).toContain("Round 1 · Match 2");
    expect(r.body).toContain(": record a game");
    expect(r.body).toContain("Run this match");
    const run = w.matches.runs.get(s.run_id);
    const m = run?.matches[0];
    await post("mika", `/crew/sessions/${s.id}`, {
      op: "game",
      match: m?.id ?? "",
      [`place_${m?.sides[0]?.side_id ?? ""}`]: "2",
      [`place_${m?.sides[1]?.side_id ?? ""}`]: "1",
    });
    expect(w.matches.crewCalls.at(-1)?.body).toEqual({
      result: [m?.sides[1]?.side_id, m?.sides[0]?.side_id],
    });
  });

  test("the team maker: random or balanced, keep apart, swap", async () => {
    const s = await createSession(w, { mode: "team_best_of_n", team_size: 2 });
    await signUp(w, s.id, "p1", "p2", "p3", "p4");
    w.matches.makeTeams(s.run_id, 2);
    const r = await page("mika", `/crew/sessions/${s.id}/teams`);
    expect(r.statusCode).toBe(200);
    for (const text of [
      "Team 1",
      "Team 2",
      "Keep apart",
      "Swap",
      "Re-roll",
      "Balanced",
      "By hand",
      "Done",
    ])
      expect(r.body).toContain(text);
    expect(pageProblems(r.body)).toEqual([]);
    const run = w.matches.runs.get(s.run_id);
    const [a, b] = run?.entrants ?? [];
    await post("mika", `/crew/sessions/${s.id}`, { op: "apart", a: a?.id ?? "", b: b?.id ?? "" });
    expect(w.matches.crewCalls.at(-1)).toMatchObject({
      path: `${s.run_id}/keep-apart`,
      body: { pairs: [[a?.id, b?.id]] },
    });
  });

  test("set-up: a new session from the form, the preview on its page", async () => {
    const made = await post("lead", "/crew/new", {
      game_name: "Demo Arena",
      label: "5v5",
      starts_at: "2026-10-29T21:30",
      mode: "team_best_of_n",
      team_size: "5",
      template: "",
      best_of: "1",
      final_best_of: "3",
      match_minutes: "25",
    });
    expect(made.statusCode).toBe(303);
    const id = /sessions\/(ts_[^?]+)/.exec(String(made.headers.location))?.[1] ?? "";
    const s = sessionOf(await w.call(null, "GET", `/api/tournament/sessions/${id}`));
    expect(s).toMatchObject({
      name: "Demo Arena 5v5",
      starts_at: "2026-10-29T19:30:00.000Z",
      settings: { team_size: 5, final_best_of: 3 },
    });
    const edit = await page("lead", `/crew/sessions/${id}/edit`);
    expect(edit.body).toMatch(/signed up\s+so far/);
    expect(edit.body).toContain("Teams of 5");
    expect(edit.body).toContain("Single elimination");
    expect(pageProblems(edit.body)).toEqual([]);
    expect((await page("mika", `/crew/sessions/${id}/edit`)).statusCode).toBe(403);
  });

  test("set-up: a game picked from the catalogue, made and edited through the form", async () => {
    const form = {
      game_id: "g_arena",
      game_name: "",
      label: "Open",
      starts_at: "2026-10-29T21:30",
      mode: "one_match",
      team_size: "1",
      template: "",
      match_minutes: "20",
    };
    const made = await post("lead", "/crew/new", form);
    expect(made.statusCode).toBe(303);
    const id = /sessions\/(ts_[^?]+)/.exec(String(made.headers.location))?.[1] ?? "";
    expect(id).not.toBe("");
    expect(sessionOf(await w.call(null, "GET", `/api/tournament/sessions/${id}`)).name).toBe(
      "Demo Arena Open",
    );
    const saved = await post("lead", `/crew/sessions/${id}/edit`, { ...form, label: "Late" });
    expect(saved.statusCode).toBe(303);
    expect(sessionOf(await w.call(null, "GET", `/api/tournament/sessions/${id}`)).name).toBe(
      "Demo Arena Late",
    );
  });

  test("My sessions: signed out sees the sign-in link; a member joins with one tap", async () => {
    const s = await createSession(w, { label: "Opener" });
    const out = await page(null, "/");
    expect(out.statusCode).toBe(200);
    expect(out.body).toContain("Sign in with Discord to play");
    expect(out.body).not.toContain(`/tournament/sessions/${s.id}/join`);
    const mine = await page("p1", "/");
    expect(mine.body).toContain(`/tournament/sessions/${s.id}/join`);
    const tap = await post("p1", `/sessions/${s.id}/join`, {});
    expect(tap.headers.location).toBe("/tournament/?done=You%20are%20in.");
    expect(
      sessionOf(await w.call(null, "GET", `/api/tournament/sessions/${s.id}`)).registered_count,
    ).toBe(1);
    expect((await page("p1", "/")).body).toContain("Leave");
    const stranger = await post("stranger", `/sessions/${s.id}/join`, {});
    expect(stranger.headers.location).toMatch(/^\/admin\/sign-in/);
  });

  test("standings and the champions page", async () => {
    const s = await createSession(w);
    await signUp(w, s.id, "p1", "p2");
    await w.matches.lock(s.run_id);
    await w.matches.settle(s.run_id);
    const st = await page("lead", "/crew/standings");
    expect(st.body).toContain("Player 1");
    expect(st.body).toContain("Confirm the 2 finalists");
    expect(pageProblems(st.body)).toEqual([]);
    const champions = await page(null, "/champions");
    expect(champions.statusCode).toBe(200);
    expect(champions.body).toContain("Session winners");
    expect(champions.body).toContain("Player 1");
    const css = await page(null, "/static/tournament.css");
    expect(css.headers["content-type"]).toContain("text/css");
  });

  test("the tie-break by player: each tied player's place in the game", async () => {
    for (const order of [
      [1, 2],
      [2, 1],
    ]) {
      const s = await createSession(w);
      await signUp(w, s.id, "p1", "p2");
      await w.matches.lock(s.run_id);
      await w.matches.settle(s.run_id, order);
    }
    const st = await page("lead", "/crew/standings");
    expect(st.body).toContain('name="tb_u_p1"');
    const t =
      (await w.call(null, "GET", "/api/tournament/tournaments")).json<{
        tournaments: { id: string }[];
      }>().tournaments[0]?.id ?? "";
    const r = await post("lead", "/crew/tie-break", {
      tournament_id: t,
      tb_u_p1: "2",
      tb_u_p2: "1",
    });
    expect(r.headers.location).toContain("done=");
    const rows = (await w.call(null, "GET", `/api/tournament/tournaments/${t}/standings`)).json<{
      standings: { person: { name: string }; rank: number }[];
    }>().standings;
    expect(rows.map((x) => [x.person.name, x.rank])).toEqual([
      ["Player 2", 1],
      ["Player 1", 2],
    ]);
  });

  test("a finished session's timeline offers nothing to press and shows what was passed over", async () => {
    const s = await createSession(w, { mode: "one_match" });
    await signUp(w, s.id, "p1", "p2");
    await w.matches.lock(s.run_id);
    await w.matches.settle(s.run_id);
    const r = await page("mika", `/crew/sessions/${s.id}`);
    expect(r.statusCode).toBe(200);
    expect(r.body).not.toContain("Run this match");
    expect(r.body).not.toContain("Run this session");
    expect(r.body).not.toContain("trn-step--now");
    expect(r.body).not.toContain("Nothing moves until you press it");
    expect(r.body).not.toMatch(/trn-step--pending/);
    expect(r.body).toContain("trn-step--skipped");
  });

  describe("an event whose admin is reachable only from the venue", () => {
    const venue = "10.0.0.5";
    const closed = (
      who: string,
      method: "GET" | "POST",
      url: string,
      ip: string,
      payload?: string,
      type?: string,
    ) =>
      w.app.inject({
        method,
        url,
        remoteAddress: "127.0.0.1",
        headers: {
          host: "closed.test",
          cookie: `lanstage_session=${who}`,
          "x-forwarded-for": ip,
          ...(method === "GET"
            ? {}
            : { "idempotency-key": `closed-${String(Math.random()).slice(2, 12)}` }),
          ...(payload === undefined ? {} : { "content-type": type ?? "application/json" }),
        },
        ...(payload === undefined ? {} : { payload }),
      });

    test("the crew pages answer 403 away from the venue, as the API does", async () => {
      const away = await closed("lead", "GET", "/crew", "203.0.113.9");
      expect(away.statusCode).toBe(403);
      const api = await closed("lead", "GET", "/api/tournament/tournaments", "203.0.113.9");
      expect(api.statusCode).toBe(200);
      expect((await closed("lead", "GET", "/crew", venue)).statusCode).toBe(200);
    });

    test("the champions' photo from the crew page reaches the API from the venue", async () => {
      const made = await closed(
        "lead",
        "POST",
        "/api/tournament/sessions",
        venue,
        JSON.stringify({
          game: { id: null, name: "Demo Game" },
          starts_at: at(90).toISOString(),
          mode: "one_match",
        }),
      );
      const t = made.json<{ session: { tournament_id: string } }>().session.tournament_id;
      const boundary = "----tournamentphoto";
      const payload = [
        `--${boundary}`,
        'Content-Disposition: form-data; name="idempotency_key"',
        "",
        "photo-from-the-venue",
        `--${boundary}`,
        'Content-Disposition: form-data; name="photo"; filename="a.jpg"',
        "Content-Type: image/jpeg",
        "",
        "not a picture",
        `--${boundary}--`,
        "",
      ].join("\r\n");
      const r = await closed(
        "lead",
        "POST",
        `/crew/photos/winner?t=${t}`,
        venue,
        payload,
        `multipart/form-data; boundary=${boundary}`,
      );
      // The picture is refused as one, never as a place where admin cannot be reached.
      expect(r.headers.location).not.toContain("admin%20is%20reachable");
      expect(r.headers.location).not.toContain("reachable");
    });
  });
});
