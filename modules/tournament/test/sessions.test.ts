// Tournaments and sessions (contracts/tournament.md): the default tournament, several more, a
// session and its run in matches, its rules, changes until Lock, removal, rights.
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
  key,
  sessionOf,
  signUp,
  world,
  type World,
} from "./helpers.js";

let pool: pg.Pool;
let w: World;

describe.skipIf(!DATABASE_URL)("tournaments and sessions", () => {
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

  test("the first session makes the default tournament and its run in matches", async () => {
    const s = await createSession(w, { label: "5v5", mode: "team_best_of_n", team_size: 5 });
    expect(s).toMatchObject({
      name: "Demo Game 5v5",
      status: "registration_open",
      tournament: { name: "Tournament" },
      registered_count: 0,
      checkin_enabled: false,
      voice_plan: "team",
      places: null,
    });
    const create = w.matches.calls.find((c) => c.call === "create");
    expect(create?.body).toMatchObject({
      purpose: "tournament_session",
      owner_id: s.id,
      game: { id: "g_demo", name: "Demo Game" },
      mode: "team_best_of_n",
      team_size: 5,
      // Only a bracket holds at most 8 sides; one match takes every team.
      team_limit: null,
      entrants: [],
    });
    expect(s.run_id).toBe(w.matches.runs.keys().next().value);
    expect(s.matches).toEqual([{ id: `${s.id}-m1`, label: "Demo Game" }]);
    expect(w.events().map((e) => e.type)).toEqual([
      "tournament.session.added",
      "tournament.registration.opened",
    ]);
    const list = json(await w.call(null, "GET", "/api/tournament/tournaments"));
    expect(list.tournaments).toMatchObject([{ name: "Tournament", is_default: true }]);
  });

  test("a retry with the same key makes one session and one run", async () => {
    const body = {
      game: { id: null, name: "Demo Game" },
      starts_at: at(90).toISOString(),
      registration_closes_at: at(60).toISOString(),
    };
    const k = key();
    const a = await w.call("lead", "POST", "/api/tournament/sessions", body, { key: k });
    const b = await w.call("lead", "POST", "/api/tournament/sessions", body, { key: k });
    expect(sessionOf(a).id).toBe(sessionOf(b).id);
    expect(w.matches.runs.size).toBe(1);
  });

  test("matches down: nothing is made, the lead is told", async () => {
    w.matches.down = true;
    const r = await w.call("lead", "POST", "/api/tournament/sessions", {
      game: { id: null, name: "Demo Game" },
      starts_at: at(90).toISOString(),
      registration_closes_at: at(60).toISOString(),
    });
    expect(r.statusCode).toBe(502);
    expect(errorCode(r)).toBe("matches_unavailable");
    expect((await pool.query("SELECT 1 FROM tournament_sessions")).rowCount).toBe(0);
  });

  test("the rules: times in order, a bracket of at most 8, the final solo without a bracket", async () => {
    const base = { game: { id: null, name: "Demo Game" }, starts_at: at(90).toISOString() };
    const post = (b: Record<string, unknown>) =>
      w.call("lead", "POST", "/api/tournament/sessions", { ...base, ...b });
    expect(errorCode(await post({ registration_closes_at: at(100).toISOString() }))).toBe(
      "invalid_request",
    );
    expect(errorCode(await post({ ends_at: at(80).toISOString() }))).toBe("invalid_request");
    expect(errorCode(await post({ is_final: true, team_size: 2 }))).toBe("invalid_request");
    expect(errorCode(await post({ is_final: true, template: "single_elimination" }))).toBe(
      "invalid_request",
    );
    expect(errorCode(await post({ mode: "solo_rounds", team_size: 2 }))).toBe("invalid_request");
    const bracket = await post({
      mode: "team_best_of_n",
      template: "double_elimination",
      team_size: 2,
      best_of: 3,
    });
    expect(bracket.statusCode).toBe(201);
    expect(w.matches.calls.at(-1)?.body).toMatchObject({ team_limit: 8 });
    expect(sessionOf(bracket)).toMatchObject({
      registration_closes_at: at(60).toISOString(),
      matches: [],
      settings: { template: "double_elimination", best_of: 3, final_best_of: 3 },
    });
  });

  test("changes before Lock go to the run; after Lock only times, place and preset", async () => {
    const s = await createSession(w, { mode: "team_best_of_n", team_size: 2 });
    const moved = await w.call("lead", "PATCH", `/api/tournament/sessions/${s.id}`, {
      starts_at: at(120).toISOString(),
      team_size: 4,
    });
    expect(sessionOf(moved)).toMatchObject({ settings: { team_size: 4 } });
    expect(w.matches.calls.find((c) => c.call === "change")?.body).toMatchObject({ team_size: 4 });
    expect(w.typed("tournament.session.changed").at(-1)?.data).toMatchObject({
      changed: ["settings", "starts_at"],
    });
    await signUp(w, s.id, "p1", "p2");
    await w.matches.lock(s.run_id);
    const late = await w.call("lead", "PATCH", `/api/tournament/sessions/${s.id}`, {
      best_of: 3,
    });
    expect(errorCode(late)).toBe("session_locked");
    const preset = await w.call("lead", "PATCH", `/api/tournament/sessions/${s.id}`, {
      show_preset: "arena",
    });
    expect(sessionOf(preset).show_preset).toBe("arena");
  });

  test("removing: before it starts its run is cancelled; a running one stays", async () => {
    const s = await createSession(w);
    const gone = await w.call("lead", "DELETE", `/api/tournament/sessions/${s.id}`);
    expect(gone.statusCode).toBe(204);
    expect(w.matches.calls.find((c) => c.call === "cancel")?.run).toBe(s.run_id);
    expect(w.typed("tournament.session.removed")[0]?.data).toMatchObject({ session_id: s.id });
    expect((await w.call(null, "GET", `/api/tournament/sessions/${s.id}`)).statusCode).toBe(404);
    const t = await createSession(w);
    await signUp(w, t.id, "p1", "p2");
    await w.matches.lock(t.run_id);
    const running = await w.call("lead", "DELETE", `/api/tournament/sessions/${t.id}`);
    expect(errorCode(running)).toBe("session_started");
  });

  test("several tournaments, each with its own sessions; the default first", async () => {
    const first = await createSession(w);
    const kids = await w.call("lead", "POST", "/api/tournament/tournaments", {
      name: "Demo Kids Cup",
    });
    expect(kids.statusCode).toBe(201);
    const kidsId = (json(kids).tournament as { id: string }).id;
    const s = await createSession(w, { tournament_id: kidsId });
    expect(s.tournament).toEqual({ id: kidsId, name: "Demo Kids Cup" });
    const list = json(await w.call(null, "GET", "/api/tournament/tournaments"));
    expect((list.tournaments as { name: string }[]).map((t) => t.name)).toEqual([
      "Tournament",
      "Demo Kids Cup",
    ]);
    const only = json(
      await w.call(null, "GET", `/api/tournament/sessions?tournament_id=${kidsId}`),
    );
    expect((only.sessions as { id: string }[]).map((x) => x.id)).toEqual([s.id]);
    expect(first.tournament_id).not.toBe(kidsId);
  });

  test("rights: the lead sets up, the crew previews, a player reads only", async () => {
    const s = await createSession(w);
    const body = { game: { id: null, name: "X" }, starts_at: at(90).toISOString() };
    expect(errorCode(await w.call("mika", "POST", "/api/tournament/sessions", body))).toBe(
      "missing_right",
    );
    expect(
      errorCode(await w.call("p1", "POST", "/api/tournament/tournaments", { name: "X" })),
    ).toBe("missing_right");
    expect(errorCode(await w.call(null, "POST", "/api/tournament/sessions", body))).toBe(
      "not_signed_in",
    );
    const preview = await w.call("mika", "GET", `/api/tournament/sessions/${s.id}/preview`);
    expect(preview.statusCode).toBe(200);
    expect(errorCode(await w.call("p1", "GET", `/api/tournament/sessions/${s.id}/preview`))).toBe(
      "missing_right",
    );
    const read = await w.call(null, "GET", `/api/tournament/sessions/${s.id}`);
    expect(json(read)).toMatchObject({ session: { id: s.id }, matches: [{ id: `${s.id}-m1` }] });
  });

  test("an archived event's tournament is read-only; another event's sessions are not here", async () => {
    const s = await createSession(w);
    const there = await w.call(null, "GET", `/api/tournament/sessions/${s.id}`, undefined, {
      host: "two.test",
    });
    expect(there.statusCode).toBe(404);
    const archived = await w.call(
      "lead",
      "POST",
      "/api/tournament/tournaments",
      { name: "X" },
      {
        host: "archived.test",
      },
    );
    expect(errorCode(archived)).toBe("event_archived");
  });
});
