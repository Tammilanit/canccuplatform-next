// The owner's internal API, the preview, tenant isolation, privacy and score screenshots.
import { assertTenantIsolation } from "@lanstage/kit/testing";
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import {
  DATABASE_URL,
  TRUNCATE,
  createRun,
  errorCode,
  freshDatabase,
  json,
  players,
  runOf,
  step,
  world,
  type World,
} from "./helpers.js";

let pool: pg.Pool;
let w: World;

const post = (path: string, body: unknown = {}, who = "mika") =>
  w.call(who, "POST", `/api/matches/runs/${path}`, body);

interface Preview {
  players: number;
  sizes: {
    team_size: number;
    teams: number;
    over_limit: boolean;
    formats: { template: { kind: string }; matches: number; estimated_minutes: number }[];
  }[];
}

describe.skipIf(!DATABASE_URL)("the owner's API and the rest", () => {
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

  test("only the purpose's owner creates a run; the run is the owner's alone", async () => {
    const other = await w.internal(
      "POST",
      "/internal/matches/runs",
      { purpose: "tournament_session", game: { name: "Demo Game" }, mode: "one_match" },
      { module: "screen" },
    );
    expect(errorCode(other)).toBe("not_owner");
    const run = await createRun(w, { owner_id: "ts_1" });
    expect(run).toMatchObject({ state: "setup", revision: 2 });
    const peek = await w.internal("GET", `/internal/matches/runs/${run.id}`, undefined, {
      module: "screen",
    });
    expect(peek.statusCode).toBe(404);
    const unsigned = await w.app.inject({
      method: "GET",
      url: `/internal/matches/runs/${run.id}?tenant_id=demo`,
    });
    expect(unsigned.statusCode).toBe(401);
    const again = await w.internal("POST", "/internal/matches/runs", {
      purpose: "tournament_session",
      owner_id: "ts_1",
      game: { name: "Demo Game" },
    });
    expect(errorCode(again)).toBe("owner_id_taken");
    const listed = json(await w.internal("GET", "/internal/matches/runs?owner_id=ts_1"))
      .runs as unknown[];
    expect(listed).toHaveLength(1);
  });

  test("solo over several rounds has no teams and no bracket", async () => {
    const r = await w.internal("POST", "/internal/matches/runs", {
      purpose: "tournament_session",
      game: { name: "Demo Game" },
      mode: "solo_rounds",
      team_size: 2,
    });
    expect(errorCode(r)).toBe("invalid_request");
  });

  test("entrants follow the sign-ups until Lock, keeping ids, teams and places", async () => {
    const run = await createRun(w, { mode: "team_best_of_n", team_size: 2, entrants: players(4) });
    const p1 = run.entrants[0]?.id;
    const changed = await w.internal("PUT", `/internal/matches/runs/${run.id}/entrants`, {
      entrants: [...players(3), ...players(1, 9)],
    });
    const after = runOf(changed);
    expect(after.entrants.map((e) => e.name)).toEqual([
      "Player 1",
      "Player 2",
      "Player 3",
      "Player 9",
    ]);
    expect(after.entrants[0]?.id).toBe(p1);
    expect(w.events().at(-1)).toMatchObject({
      type: "matches.run.changed",
      data: { changed: ["entrants"] },
    });
    await post(`${run.id}/steps/move_to_lobby`);
    await post(`${run.id}/teams/build`, { how: "random" });
    for (const s of ["make_teams", "announce", "lock_and_start"])
      await post(`${run.id}/steps/${s}`);
    const late = await w.internal("PUT", `/internal/matches/runs/${run.id}/entrants`, {
      entrants: players(4),
    });
    expect(errorCode(late)).toBe("run_locked");
  });

  test("a mode change before Lock: the teams go and the steps follow the new mode", async () => {
    const run = await createRun(w, { mode: "team_best_of_n", team_size: 2 });
    await post(`${run.id}/teams/build`, { how: "random" });
    await post(`${run.id}/steps/make_teams`);
    const solo = runOf(
      await w.internal("PATCH", `/internal/matches/runs/${run.id}`, {
        mode: "one_match",
        team_size: 1,
      }),
    );
    expect(solo.teams).toEqual([]);
    expect(step(solo, "make_teams")?.state).toBe("not_needed");
    const back = runOf(
      await w.internal("PATCH", `/internal/matches/runs/${run.id}`, {
        mode: "team_best_of_n",
        team_size: 2,
      }),
    );
    expect(step(back, "make_teams")?.state).toBe("pending");
  });

  test("the owner cancels its own run, with a reason; the rooms go", async () => {
    const run = await createRun(w);
    const done = await w.internal("POST", `/internal/matches/runs/${run.id}/cancel`, {
      reason: "The session was removed.",
    });
    expect(runOf(done)).toMatchObject({
      state: "cancelled",
      cancel_reason: "The session was removed.",
    });
    expect(w.events().at(-1)).toMatchObject({ type: "matches.run.cancelled" });
    const again = await w.internal("POST", `/internal/matches/runs/${run.id}/cancel`, {});
    expect(errorCode(again)).toBe("run_cancelled");
    const other = await w.internal(
      "POST",
      `/internal/matches/runs/${run.id}/cancel`,
      {},
      { module: "pizza" },
    );
    expect(other.statusCode).toBe(404);
  });

  test("the preview: every fitting format per team size, with an estimated length", async () => {
    const run = await createRun(w, {
      mode: "team_best_of_n",
      entrants: players(20),
      team_limit: 8,
      best_of: 1,
      final_best_of: 3,
      match_minutes: 20,
      changeover_minutes: 5,
      teams_per_match: { min: 2, max: 4 },
    });
    const p = json(
      await w.call("mika", "GET", `/api/matches/runs/${run.id}/preview?team_sizes=5,4,2`),
    ) as unknown as Preview;
    expect(p.sizes.map((s) => [s.team_size, s.teams, s.over_limit])).toEqual([
      [5, 4, false],
      [4, 5, false],
      [2, 10, true],
    ]);
    const single = p.sizes[0]?.formats.find((f) => f.template.kind === "single_elimination");
    // Round 1 (one game), then the final at best of 3: four games, three changeovers.
    expect(single).toMatchObject({ matches: 3, estimated_minutes: 4 * 20 + 3 * 5 });
    const heat = p.sizes[0]?.formats.find((f) => f.template.kind === "heat");
    expect(heat?.estimated_minutes).toBe(20);
    // It follows the sign-ups.
    await w.internal("PUT", `/internal/matches/runs/${run.id}/entrants`, { entrants: players(24) });
    const more = json(
      await w.internal("GET", `/internal/matches/runs/${run.id}/preview?team_sizes=5`),
    ) as unknown as Preview;
    expect(more.sizes[0]?.teams).toBe(4);
    expect(more.players).toBe(24);
  });

  test("a run, its rosters and its events stay in their own event", async () => {
    await assertTenantIsolation(
      {
        seed: async (tenant, marker) => {
          const run = await createRun(w, { owner_id: marker, entrants: players(3) }, tenant);
          const body = { kind: "lobby", present: [], possible: [marker] };
          const host = { host: `${tenant}.test` };
          await w.call("mika", "POST", `/api/matches/runs/${run.id}/rosters`, body, host);
        },
        read: async (tenant) => {
          const host = { host: `${tenant}.test` };
          const runs = json(await w.call("mika", "GET", "/api/matches/runs", undefined, host))
            .runs as { id: string }[];
          const rosters = [];
          for (const r of runs)
            rosters.push(
              json(
                await w.call("mika", "GET", `/api/matches/runs/${r.id}/rosters`, undefined, host),
              ),
            );
          return { runs, rosters, events: w.events(tenant) };
        },
      },
      ["demo", "two"],
    );
  });

  test("score screenshots: a player's is a draft until the runner saves it", async () => {
    const run = await createRun(w, { entrants: players(3) });
    const r = runOf(await post(`${run.id}/steps/lock_and_start`));
    const m = r.matches[0]?.id ?? "";
    const mine = await post(
      `${run.id}/matches/${m}/screenshots`,
      { file: "demo/matches/shot-1.png", draft: { places: [] } },
      "p1",
    );
    expect(mine.statusCode).toBe(201);
    // The run is crew-only: a player's answer is the screenshot's id and nothing else.
    expect(Object.keys(json(mine))).toEqual(["screenshot_id"]);
    const stranger = await post(`${run.id}/matches/${m}/screenshots`, { file: "x.png" }, "p7");
    expect(errorCode(stranger)).toBe("not_a_player");
    const list = async () =>
      json(await w.call("mika", "GET", `/api/matches/runs/${run.id}/matches/${m}/screenshots`))
        .screenshots as { source: string; state: string }[];
    expect(await list()).toMatchObject([{ source: "player", state: "draft" }]);
    const shot = json(mine).screenshot_id as string;
    expect(
      (await post(`${run.id}/matches/${m}/screenshots/${shot}/decide`, { decision: "saved" }, "p1"))
        .statusCode,
    ).toBe(403);
    await post(`${run.id}/matches/${m}/screenshots/${shot}/decide`, { decision: "saved" });
    expect(await list()).toMatchObject([{ state: "saved" }]);
  });

  test("the hub's export and delete: a locked run keeps the slot, anonymised", async () => {
    const run = await createRun(w, { entrants: players(3) });
    await post(`${run.id}/rosters`, {
      kind: "lobby",
      present: [run.entrants[0]?.id],
      possible: [],
    });
    await post(`${run.id}/steps/lock_and_start`);
    const setup = await createRun(w, { entrants: players(3) });
    const exported = json(await w.call("p1", "GET", "/api/matches/me/export"));
    expect((exported.entrants as unknown[]).length).toBe(2);
    expect((exported.rosters as unknown[]).length).toBe(1);
    expect((await w.call("p1", "DELETE", "/api/matches/me")).statusCode).toBe(204);
    const gone = json(await w.call("p1", "GET", "/api/matches/me/export"));
    expect(gone).toEqual({
      entrants: [],
      requests: [],
      rosters: [],
      screenshots: [],
      placements: [],
    });
    const locked = runOf(await w.call("mika", "GET", `/api/matches/runs/${run.id}`));
    expect(locked.entrants.map((e) => e.name)).toContain("Removed player");
    const open = runOf(await w.call("mika", "GET", `/api/matches/runs/${setup.id}`));
    expect(open.entrants).toHaveLength(2);
  });

  test("the hub's delete drops a draft screenshot, unnames a saved one and the placement", async () => {
    const run = await createRun(w, { entrants: players(3) });
    const r = runOf(await post(`${run.id}/steps/lock_and_start`));
    const m = r.matches[0]?.id ?? "";
    const shot = async (file: string) =>
      json(await post(`${run.id}/matches/${m}/screenshots`, { file, draft: { places: [] } }, "p1"))
        .screenshot_id as string;
    const draft = await shot("demo/matches/shot-1.png");
    const saved = await shot("demo/matches/shot-2.png");
    await post(`${run.id}/matches/${m}/screenshots/${saved}/decide`, { decision: "saved" });
    const order = ["u_p1", "u_p2", "u_p3"].map(
      (u) => r.entrants.find((e) => e.user_id === u)?.id ?? "",
    );
    expect((await post(`${run.id}/matches/${m}/games`, { result: order })).statusCode).toBe(200);
    await post(`${run.id}/steps/start_scoring`);
    expect(runOf(await post(`${run.id}/steps/score_ready`)).state).toBe("done");
    const before = json(await w.call("p1", "GET", "/api/matches/me/export"));
    expect((before.screenshots as unknown[]).length).toBe(2);
    expect((before.placements as unknown[]).length).toBe(1);

    expect((await w.call("p1", "DELETE", "/api/matches/me")).statusCode).toBe(204);
    const shots = await pool.query<{ id: string; by: string | null; name: string | null }>(
      `SELECT id, uploaded_by_user_id AS by, uploaded_by_name AS name FROM matches_screenshots`,
    );
    expect(shots.rows.map((s) => s.id)).not.toContain(draft);
    expect(shots.rows).toEqual([{ id: saved, by: null, name: null }]);
    const placed = await pool.query<{ placements: { people: Record<string, unknown>[] }[] }>(
      `SELECT placements FROM matches_runs WHERE id = $1`,
      [run.id],
    );
    const people = placed.rows[0]?.placements.flatMap((p) => p.people) ?? [];
    expect(people).toContainEqual({ user_id: null, discord_user_id: null, name: "Removed player" });
    expect(people.map((p) => p.user_id)).toEqual(expect.arrayContaining(["u_p2", "u_p3"]));
    expect(JSON.stringify(people)).not.toMatch(/u_p1|Player 1|100000000000000001/);
    const after = json(await w.call("p1", "GET", "/api/matches/me/export"));
    expect(after).toMatchObject({ screenshots: [], placements: [] });
  });

  test("the hub's delete also clears the caller's person from the bot's requests", async () => {
    const run = await createRun(w, { entrants: players(3) });
    await post(`${run.id}/steps/move_to_lobby`);
    const held = () =>
      pool.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM matches_requests WHERE payload::text LIKE '%u_p1%' OR answer::text LIKE '%u_p1%'`,
      );
    expect((await held()).rows[0]?.n).toBeGreaterThan(0);
    expect((await w.call("p1", "DELETE", "/api/matches/me")).statusCode).toBe(204);
    expect((await held()).rows[0]?.n).toBe(0);
  });

  test("an archived event's runs are read-only", async () => {
    const run = await createRun(w, {}, "archived");
    const r = await w.call(
      "mika",
      "POST",
      `/api/matches/runs/${run.id}/steps/move_to_lobby`,
      {},
      { host: "archived.test" },
    );
    expect(errorCode(r)).toBe("event_archived");
  });
});
