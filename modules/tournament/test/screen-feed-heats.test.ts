// The screens' read for step 12 (#1495, contracts/tournament.md, The screens' read): a session of
// heats' progress (D10), the sessions a countdown names with their game and teams (L9), when the
// standings were last corrected (E7), the sessions cancelled or postponed a moment ago (E8), and
// each of the event's tournaments for a box tied to one (D9).
import type pg from "pg";
import { ServiceIdentity } from "@lanstage/kit";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import {
  DATABASE_URL,
  SERVICE_KEY,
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

const SCREEN = new ServiceIdentity({ module: "screen", key: SERVICE_KEY });

type Data = Record<string, unknown>;

async function feed() {
  const r = await w.app.inject({
    method: "GET",
    url: "/internal/tournament/screen?tenant_id=demo",
    headers: { host: "tournament:8080", ...SCREEN.headers("tournament") },
  });
  expect(r.statusCode).toBe(200);
  return r.json<Data>();
}

/** A heat of the default cup: sign-up closes 30 min before it starts. */
const heat = (label: string, startsMin: number, body: Data = {}) =>
  createSession(w, {
    label,
    starts_at: at(startsMin).toISOString(),
    registration_closes_at: at(startsMin - 30).toISOString(),
    ...body,
  });

/** A heat played to its result: p1 1st, p2 2nd. */
async function played(label: string, startsMin: number, body: Data = {}) {
  const s = await heat(label, startsMin, body);
  await signUp(w, s.id, "p1", "p2");
  await w.matches.lock(s.run_id);
  await w.matches.settle(s.run_id, [1, 2]);
  return s;
}

describe.skipIf(!DATABASE_URL)("the screens' read: heats, countdowns, corrections, pins", () => {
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

  test("a session of heats has progress: heats done, live and to come, and the final's time", async () => {
    await played("Heat 1", 90);
    const live = await heat("Heat 2", 150);
    await heat("Heat 3", 210);
    await heat("Final", 300, { is_final: true });
    expect((await feed()).progress).toMatchObject({
      mode: "heats",
      heat: 2,
      heats: 3,
      heats_done: 1,
      heats_live: 0,
      matches_done: 1,
      matches_total: 3,
      text: "Heat 2 of 3",
      line: "1 of 3 heats done",
      final_at: at(300).toISOString(),
    });
    await signUp(w, live.id, "p1", "p2", "p3");
    await w.matches.lock(live.run_id);
    expect((await feed()).progress).toMatchObject({
      mode: "heats",
      title: "Tournament",
      session: { id: live.id },
      heat: 2,
      heats_done: 1,
      heats_live: 1,
      text: "Heat 2 of 3",
      line: "Heat 1 done · heat 2 live",
    });
  });

  test("a bracket keeps its rounds; no heat played yet is no progress", async () => {
    await heat("Heat 1", 90);
    await heat("Heat 2", 150);
    expect((await feed()).progress).toBeNull();
    const cup = await heat("Cup", 120, {
      mode: "team_best_of_n",
      team_size: 1,
      template: "single_elimination",
    });
    await signUp(w, cup.id, "p1", "p2", "p3", "p4");
    await w.matches.lock(cup.run_id, true);
    expect((await feed()).progress).toMatchObject({ mode: "bracket", round: 1 });
  });

  test("between heats, a bracket heat played last still gives the heats' progress", async () => {
    const cup = await heat("Heat 1", 90, { mode: "team_best_of_n", team_size: 1, template: "single_elimination" }); // prettier-ignore
    await signUp(w, cup.id, "p1", "p2", "p3", "p4");
    await w.matches.lock(cup.run_id, true);
    await w.matches.settle(cup.run_id);
    await heat("Heat 2", 150);
    expect((await feed()).progress).toMatchObject({
      mode: "heats",
      heat: 2,
      heats: 2,
      heats_done: 1,
      heats_live: 0,
      text: "Heat 2 of 2",
    });
  });

  test("a running bracket's progress comes before another tournament's heat locked earlier", async () => {
    const cup = await heat("Cup", 120, { mode: "team_best_of_n", team_size: 1, template: "single_elimination" }); // prettier-ignore
    const made = await w.call("lead", "POST", "/api/tournament/tournaments", { name: "Kids Cup" });
    const kids = String((json(made).tournament as Data).id);
    const kidsHeat = await heat("Kids 1", 90, { tournament_id: kids });
    await signUp(w, kidsHeat.id, "p1", "p2");
    await w.matches.lock(kidsHeat.run_id);
    await signUp(w, cup.id, "p1", "p2", "p3", "p4");
    await w.matches.lock(cup.run_id, true);
    expect((await feed()).progress).toMatchObject({ mode: "bracket", session: { id: cup.id } });
  });

  test("the heats name no final ahead once the final is played", async () => {
    await played("Heat 1", 90);
    const final = await heat("Final", 150, { is_final: true });
    // The final's players are the finalists: its run's start is the status the read goes by.
    await pool.query(`UPDATE tournament_sessions SET status = 'running' WHERE id = $1`, [final.id]);
    expect((await feed()).progress).toMatchObject({ mode: "heats", final_at: null });
  });

  test("the sessions a countdown names: the game, the teams left and the players", async () => {
    const solo = await heat("Heat 1", 90);
    await signUp(w, solo.id, "p1", "p2", "p3");
    const teams = await heat("5v5", 150, { mode: "team_best_of_n", team_size: 2 });
    await signUp(w, teams.id, "p1", "p2", "p3", "p4");
    const sessions = (await feed()).sessions as Data[];
    expect(sessions).toEqual([
      {
        id: solo.id,
        tournament_id: solo.tournament_id,
        game: { id: "g_demo", name: "Demo Game", art_url: null },
        team_size: 1,
        players: 3,
        teams_left: 3,
      },
      expect.objectContaining({ id: teams.id, team_size: 2, players: 4, teams_left: 2 }),
    ]);
  });

  test("a correction stamps the standings; a session's result does not", async () => {
    const s = await played("Heat 1", 90);
    expect((await feed()).leaderboard).toMatchObject({ corrected_at: null });
    expect(w.typed("tournament.leaderboard.changed").at(-1)?.data).toMatchObject({ corrected: false }); // prettier-ignore
    w.now = at(5);
    const r = await w.call("lead", "POST", `/api/tournament/sessions/${s.id}/corrections`, {
      reason: "Swapped places",
      players: [
        { user_id: "u_p1", rank: 2 },
        { user_id: "u_p2", rank: 1 },
      ],
    });
    expect(r.statusCode).toBe(200);
    expect((await feed()).leaderboard).toMatchObject({ corrected_at: at(5).toISOString() });
    expect(w.typed("tournament.leaderboard.changed").at(-1)?.data).toMatchObject({ corrected: true }); // prettier-ignore
  });

  test("a session's result after a correction leaves the standings uncorrected", async () => {
    const s = await played("Heat 1", 90);
    w.now = at(5);
    const players = [
      { user_id: "u_p1", rank: 2 },
      { user_id: "u_p2", rank: 1 },
    ];
    const body = { reason: "Swapped places", players };
    expect((await w.call("lead", "POST", `/api/tournament/sessions/${s.id}/corrections`, body)).statusCode).toBe(200); // prettier-ignore
    w.now = at(6);
    await played("Heat 2", 150);
    expect((await feed()).leaderboard).toMatchObject({ corrected_at: null });
  });

  test("a new points table corrects the standings too", async () => {
    const s = await played("Heat 1", 90);
    w.now = at(5);
    const points = { ranks: [10, 5], rest: 1, no_show: 0 };
    const r = await w.call("lead", "PATCH", `/api/tournament/tournaments/${s.tournament_id}`, {
      settings: { points },
      reason: "New table",
    });
    expect(r.statusCode).toBe(200);
    expect(w.typed("tournament.leaderboard.changed").at(-1)?.data).toMatchObject({ corrected: true }); // prettier-ignore
  });

  test("a session cancelled or postponed a moment ago is struck, for ten minutes", async () => {
    const gone = await heat("Heat 1", 90);
    const later = await heat("Heat 2", 150);
    w.now = at(10);
    expect((await w.call("mika", "POST", `/api/tournament/sessions/${gone.id}/cancel`, { reason: "No players" })).statusCode).toBe(200); // prettier-ignore
    w.now = at(12);
    expect((await w.call("mika", "POST", `/api/tournament/sessions/${later.id}/delay`, { minutes: 30, scope: "session" })).statusCode).toBe(200); // prettier-ignore
    expect((await feed()).struck).toEqual([
      {
        id: gone.id,
        tournament_id: gone.tournament_id,
        name: "Demo Game Heat 1",
        game: { id: "g_demo", name: "Demo Game" },
        state: "cancelled",
        at: at(10).toISOString(),
        starts_at: at(90).toISOString(),
        was_starts_at: at(90).toISOString(),
      },
      expect.objectContaining({
        id: later.id,
        state: "postponed",
        at: at(12).toISOString(),
        starts_at: at(180).toISOString(),
        was_starts_at: at(150).toISOString(),
      }),
    ]);
    w.now = at(21);
    expect((await feed()).struck).toEqual([expect.objectContaining({ id: later.id })]);
  });

  test("a Test Cup's hold a week ahead and its put-back are no postponement", async () => {
    const held = await heat("Heat 1", 150);
    // As the Test Cup's driver moves it (test-run/hold.ts): the times, and the history's delay.
    const shift = async (minutes: number) => {
      await pool.query(`UPDATE tournament_sessions SET starts_at = starts_at + make_interval(mins => $2) WHERE id = $1`, [held.id, minutes]); // prettier-ignore
      await pool.query(`INSERT INTO tournament_history (tenant_id, tournament_id, session_id, action, actor_name, at, data) VALUES ('demo', $1, $2, 'session.delayed', 'Test run', $3, $4)`, [held.tournament_id, held.id, w.now, { minutes }]); // prettier-ignore
    };
    w.now = at(10);
    await shift(7 * 24 * 60);
    expect((await feed()).struck).toEqual([]);
    w.now = at(12);
    await shift(2 - 7 * 24 * 60);
    expect((await feed()).struck).toEqual([]);
  });

  test("each tournament on its own, for a box tied to one", async () => {
    await played("Heat 1", 90);
    const made = await w.call("lead", "POST", "/api/tournament/tournaments", { name: "Kids Cup" });
    const kids = String((json(made).tournament as Data).id);
    await played("Kids 1", 95, { tournament_id: kids });
    const f = await feed();
    const all = f.tournaments as Data[];
    expect(all.map((t) => t.name)).toEqual(["Kids Cup", "Tournament"]);
    const mine = all.find((t) => t.id === kids) as Data;
    expect(mine).toMatchObject({
      leaderboard: { title: "Kids Cup standings", tournament_id: kids },
      bracket: { session: { game_name: "Demo Game" } },
      progress: { mode: "heats", title: "Kids Cup", heats: 1 },
      finalists: null,
    });
    expect(Object.keys(mine).sort()).toEqual(["bracket", "finalists", "id", "leaderboard", "name", "progress"]); // prettier-ignore
  });

  test("a tournament with no session in the window shows the standings of its final ahead", async () => {
    await heat("Heat 1", 90);
    const made = await w.call("lead", "POST", "/api/tournament/tournaments", { name: "Kids Cup" });
    const kids = String((json(made).tournament as Data).id);
    w.now = at(-3 * 24 * 60 - 60);
    await played("Kids 1", -3 * 24 * 60, { tournament_id: kids });
    w.now = at(0);
    await heat("Kids final", 3 * 24 * 60, { tournament_id: kids, is_final: true });
    const mine = ((await feed()).tournaments as Data[]).find((t) => t.id === kids);
    expect(mine?.leaderboard).toMatchObject({ title: "Kids Cup standings", cup: "Kids Cup", tournament_id: kids }); // prettier-ignore
  });
});
