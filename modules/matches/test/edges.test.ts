// The edges #955's reviews found: double presses before the bot answers, rooms made after the run
// ended, a mode-only change, a cancelled run's results, a solo restart, an entrant who signs in
// later, the upkeep of internal-only events, the export of the bot's requests, and a crew member's
// screenshot sent as a player (as=player).
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { FakeBot } from "./fake-bot.js";
import {
  DATABASE_URL,
  TRUNCATE,
  createRun,
  errorCode,
  freshDatabase,
  json,
  players,
  runOf,
  world,
  type World,
} from "./helpers.js";

let pool: pg.Pool;
let w: World;
let bot: FakeBot;

const post = (path: string, body: unknown = {}) =>
  w.call("mika", "POST", `/api/matches/runs/${path}`, body);
const read = async (run: string) => runOf(await w.call("mika", "GET", `/api/matches/runs/${run}`));
const typed = (type: string) => w.events().filter((e) => e.type === type);

describe.skipIf(!DATABASE_URL)("the edges #955's reviews found", () => {
  beforeAll(async () => {
    pool = await freshDatabase();
  });
  afterAll(async () => {
    await pool.end();
  });
  beforeEach(async () => {
    await pool.query(TRUNCATE);
    w = await world(pool);
    bot = new FakeBot(w);
  });

  test("a second lobby press before the bot answers asks for no second room", async () => {
    const run = await createRun(w, { entrants: players(3) });
    await post(`${run.id}/lobby`);
    await w.internal("POST", `/internal/matches/runs/${run.id}/lobby`, {});
    expect(typed("matches.run.rooms_requested")).toHaveLength(1);
    await bot.answer();
    expect((await read(run.id)).rooms.map((r) => r.room_key)).toEqual(["lobby"]);
  });

  test("announce, undo and announce again before the bot answers ask for no second team rooms", async () => {
    const run = await createRun(w, { mode: "team_best_of_n", team_size: 2, entrants: players(4) });
    await post(`${run.id}/teams/build`, { how: "random" });
    await post(`${run.id}/steps/make_teams`);
    await post(`${run.id}/steps/announce`);
    await w.call("mika", "DELETE", `/api/matches/runs/${run.id}/steps/announce`);
    expect((await post(`${run.id}/steps/announce`)).statusCode).toBe(200);
    expect(typed("matches.run.rooms_requested")).toHaveLength(1);
    expect(typed("matches.run.moves_requested")).toHaveLength(2);
  });

  test("rooms the bot makes after Cancel are released, never kept", async () => {
    const run = await createRun(w, { entrants: players(3) });
    await post(`${run.id}/lobby`);
    await post(`${run.id}/cancel`, {});
    expect(typed("matches.run.rooms_released")).toHaveLength(0);
    await bot.answer();
    expect((await read(run.id)).rooms).toEqual([]);
    const released = typed("matches.run.rooms_released");
    expect(released).toHaveLength(1);
    expect(released[0]?.data).toMatchObject({ reason: "cancelled" });
    expect((released[0]?.data.channel_ids as string[])[0]).toMatch(/^3/);
  });

  test("rooms the bot makes after Score ready are released as finished", async () => {
    const run = await createRun(w, { entrants: players(3) });
    await post(`${run.id}/lobby`);
    const [a, b, c] = run.entrants.map((e) => e.id);
    await post(`${run.id}/steps/lock_and_start`);
    const r = await read(run.id);
    await post(`${run.id}/matches/${r.matches[0]?.id ?? ""}/games`, { result: [a, b, c] });
    await post(`${run.id}/steps/start_scoring`);
    expect((await post(`${run.id}/steps/score_ready`)).statusCode).toBe(200);
    await bot.answer();
    expect((await read(run.id)).rooms).toEqual([]);
    expect(typed("matches.run.rooms_released")[0]?.data).toMatchObject({ reason: "finished" });
  });

  test("the lobby routes refuse a cancelled run", async () => {
    const run = await createRun(w, { entrants: players(3) });
    await post(`${run.id}/cancel`, {});
    expect(errorCode(await post(`${run.id}/lobby`))).toBe("run_cancelled");
    const internal = await w.internal("POST", `/internal/matches/runs/${run.id}/lobby`, {});
    expect(errorCode(internal)).toBe("run_cancelled");
    expect(typed("matches.run.rooms_requested")).toHaveLength(0);
  });

  test("a PATCH changing only the mode keeps the other settings", async () => {
    const run = await createRun(w, {
      mode: "team_best_of_n",
      team_size: 2,
      team_limit: 8,
      teams_per_match: { min: 2, max: 2 },
      match_minutes: 35,
      third_place: true,
      changeover_minutes: 9,
    });
    const changed = await w.internal("PATCH", `/internal/matches/runs/${run.id}`, {
      mode: "one_match",
    });
    expect(changed.statusCode).toBe(200);
    expect((json(changed).run as { settings: unknown }).settings).toMatchObject({
      team_size: 2,
      team_limit: 8,
      teams_per_match: { min: 2, max: 2 },
      match_minutes: 35,
      third_place: true,
      changeover_minutes: 9,
      best_of: 1,
    });
    const solo = await w.internal("PATCH", `/internal/matches/runs/${run.id}`, {
      mode: "solo_rounds",
    });
    expect(solo.statusCode).toBe(200);
    expect((json(solo).run as { settings: unknown }).settings).toMatchObject({
      team_size: 1,
      template: null,
      rounds: 3,
      team_limit: 8,
      match_minutes: 35,
    });
  });

  test("a cancelled run takes no games, game edits or screenshots", async () => {
    const run = await createRun(w, { mode: "team_best_of_n", best_of: 3, entrants: players(2) });
    const r = runOf(await post(`${run.id}/steps/lock_and_start`));
    const m = r.matches[0];
    const side = m?.sides[0]?.side_id;
    await post(`${run.id}/matches/${m?.id ?? ""}/games`, { result: [side] });
    await post(`${run.id}/cancel`, {});
    const base = `${run.id}/matches/${m?.id ?? ""}`;
    expect(errorCode(await post(`${base}/games`, { result: [side] }))).toBe("run_cancelled");
    const edit = await w.call("mika", "PUT", `/api/matches/runs/${base}/games/1`, {
      result: [side],
    });
    expect(errorCode(edit)).toBe("run_cancelled");
    expect(errorCode(await post(`${base}/screenshots`, { file: "f/1.png" }))).toBe("run_cancelled");
    const player = await w.call("p1", "POST", `/api/matches/runs/${base}/screenshots`, {
      file: "f/2.png",
    });
    expect(errorCode(player)).toBe("run_cancelled");
  });

  test("Restart in solo over several rounds keeps the rounds already played", async () => {
    const run = await createRun(w, { mode: "solo_rounds", rounds: 3, entrants: players(3) });
    const r = runOf(await post(`${run.id}/steps/lock_and_start`));
    const ids = r.entrants.map((e) => e.id);
    const path = `${run.id}/matches/${r.matches[0]?.id ?? ""}/games`;
    await post(path, { result: ids });
    await post(path, { result: [...ids].reverse() });
    expect((await post(`${run.id}/restart`, {})).statusCode).toBe(200);
    const { rows } = await pool.query<{ number: number }>(
      `SELECT number FROM matches_games WHERE match_id = $1 ORDER BY number`,
      [r.matches[0]?.id],
    );
    expect(rows.map((x) => x.number)).toEqual([1, 2]);
    expect((await post(path, { result: ids })).statusCode).toBe(200);
  });

  test("an entrant first sent with a Discord id alone keeps team, pin and place with a user id", async () => {
    const [p1, p2, p3, p4] = players(4);
    const anon = { ...p1, user_id: null };
    const run = await createRun(w, {
      mode: "team_best_of_n",
      team_size: 2,
      entrants: [anon, p2, p3, p4],
    });
    const first = run.entrants[0];
    const built = runOf(await post(`${run.id}/teams/build`, { how: "random" }));
    const team = built.teams.find((t) => t.members.some((m) => m.entrant_id === first?.id));
    await post(`${run.id}/teams/pin`, { entrant_id: first?.id, pinned: true });
    const after = runOf(
      await w.internal("PUT", `/internal/matches/runs/${run.id}/entrants`, {
        entrants: [p1, p2, p3, p4],
      }),
    );
    const again = after.entrants.find((e) => e.user_id === p1?.user_id);
    expect(again?.id).toBe(first?.id);
    const kept = after.teams.find((t) => t.id === team?.id);
    expect(kept?.members.find((m) => m.entrant_id === first?.id)?.pinned).toBe(true);
    expect(after.entrants.map((e) => e.id)).toEqual(run.entrants.map((e) => e.id));
  });

  test("an event served only through the internal API is in the hourly upkeep", async () => {
    await createRun(w, {}, "two");
    const { rows } = await pool.query<{ tenant_id: string }>(
      `SELECT tenant_id FROM matches_tenants`,
    );
    expect(rows.map((x) => x.tenant_id)).toEqual(["two"]);
  });

  test("the export lists the caller's entries in the bot's requests, nobody else's", async () => {
    const run = await createRun(w, { entrants: players(3) });
    await post(`${run.id}/steps/move_to_lobby`);
    const exported = json(await w.call("p1", "GET", "/api/matches/me/export"));
    const requests = exported.requests as {
      run_id: string;
      kind: string;
      entries: { person: { user_id: string } }[];
    }[];
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({ run_id: run.id, kind: "moves" });
    expect(requests[0]?.entries.map((x) => x.person.user_id)).toEqual(["u_p1"]);
    await w.call("p1", "DELETE", "/api/matches/me");
    expect(json(await w.call("p1", "GET", "/api/matches/me/export")).requests).toEqual([]);
  });

  test("a crew member's screenshot sent as a player (as=player) is a player's draft", async () => {
    const mika = { user_id: "u_mika", discord_user_id: "100000000000009999", name: "Mika" };
    const run = await createRun(w, { entrants: [...players(2), mika] });
    const r = runOf(await post(`${run.id}/steps/lock_and_start`));
    const base = `${run.id}/matches/${r.matches[0]?.id ?? ""}/screenshots`;
    expect((await post(`${base}?as=player`, { file: "f/hub.png" })).statusCode).toBe(201);
    expect((await post(base, { file: "f/crew.png" })).statusCode).toBe(201);
    const outsider = await w.call("sanna", "POST", `/api/matches/runs/${base}?as=player`, {
      file: "f/x.png",
    });
    expect(errorCode(outsider)).toBe("not_a_player");
    const list = json(await w.call("mika", "GET", `/api/matches/runs/${base}`)).screenshots as {
      file: string;
      source: string;
    }[];
    expect(Object.fromEntries(list.map((x) => [x.file, x.source]))).toEqual({
      "f/hub.png": "player",
      "f/crew.png": "crew",
    });
  });
});
