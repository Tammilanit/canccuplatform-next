// The team maker (design section 8): random or balanced by earlier results in the same game,
// keep-apart pairs, leftovers; swap, place, pin; last time's pairs offered, never applied.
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
  world,
  type RunJson,
  type World,
} from "./helpers.js";

let pool: pg.Pool;
let w: World;

const post = (path: string, body: unknown = {}) =>
  w.call("mika", "POST", `/api/matches/runs/${path}`, body);
const ids = (run: RunJson, userIds: string[]) =>
  userIds.map((u) => run.entrants.find((e) => e.user_id === u)?.id ?? "");
const teamOf = (run: RunJson, entrant: string) =>
  run.teams.find((t) => t.members.some((m) => m.entrant_id === entrant))?.id;

/** A settled solo run of the same game where p1 won, p2 came second, and so on. */
async function earlierRun(n: number): Promise<void> {
  const run = await createRun(w, { entrants: players(n) });
  const locked = runOf(await post(`${run.id}/steps/lock_and_start`));
  const match = locked.matches[0]?.id ?? "";
  const order = ids(
    locked,
    players(n).map((p) => p.user_id),
  );
  expect((await post(`${run.id}/matches/${match}/games`, { result: order })).statusCode).toBe(200);
  await post(`${run.id}/steps/start_scoring`);
  expect(runOf(await post(`${run.id}/steps/score_ready`)).state).toBe("done");
}

describe.skipIf(!DATABASE_URL)("the team maker", () => {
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

  const teamRun = (n: number, extra: Record<string, unknown> = {}) =>
    createRun(w, { mode: "team_best_of_n", team_size: 2, entrants: players(n), ...extra });

  test("random teams of the run's size; who does not fit is a leftover, the latest sign-up", async () => {
    const run = await teamRun(5);
    const built = runOf(await post(`${run.id}/teams/build`, { how: "random" }));
    expect(built.teams.map((t) => t.members.length)).toEqual([2, 2]);
    expect(built.teams.every((t) => t.formed_by === "random")).toBe(true);
    expect(built.leftovers).toEqual(ids(built, ["u_p5"]));
  });

  test("at most the caller's limit of teams", async () => {
    const run = await teamRun(8, { team_limit: 3 });
    const built = runOf(await post(`${run.id}/teams/build`, { how: "random" }));
    expect(built.teams).toHaveLength(3);
    expect(built.leftovers).toHaveLength(2);
  });

  test("balanced from earlier results in the same game; someone new counts as average", async () => {
    await earlierRun(4);
    w.now = new Date(w.now.getTime() + 3600_000);
    // p1 (won) and p2 (second) played before; p5 and p6 are new.
    const run = await teamRun(4, { entrants: [...players(2), ...players(2, 5)] });
    const maker = json(await w.call("mika", "GET", `/api/matches/runs/${run.id}/team-maker`));
    const strengths = maker.strengths as Record<string, number>;
    const [p1, p2, p5, p6] = ids(run, ["u_p1", "u_p2", "u_p5", "u_p6"]);
    expect([p1, p2, p5, p6].map((id) => strengths[id as string])).toEqual([100, 67, 83, 83]);
    // The most even totals, every time: 100 + 67 against the two new players' 83 + 83.
    for (let i = 0; i < 5; i++) {
      const built = runOf(await post(`${run.id}/teams/build`, { how: "balanced" }));
      expect(built.teams.every((t) => t.formed_by === "crew")).toBe(true);
      expect(teamOf(built, p1 as string)).toBe(teamOf(built, p2 as string));
      expect(teamOf(built, p5 as string)).toBe(teamOf(built, p6 as string));
    }
  });

  test("keep-apart pairs are kept apart; a pair naming one player twice is refused", async () => {
    const run = await teamRun(4);
    const [a, b] = ids(run, ["u_p1", "u_p2"]) as [string, string];
    const twice = await post(`${run.id}/keep-apart`, { pairs: [[a, a]] });
    expect(errorCode(twice)).toBe("invalid_request");
    await post(`${run.id}/keep-apart`, { pairs: [[a, b]] });
    for (let i = 0; i < 5; i++) {
      const built = runOf(await post(`${run.id}/teams/build`, { how: "random" }));
      expect(teamOf(built, a)).not.toBe(teamOf(built, b));
    }
  });

  test("swap, place and pin by hand; a re-roll keeps the pinned player's team", async () => {
    const run = await teamRun(5);
    let built = runOf(await post(`${run.id}/teams/build`, { how: "random" }));
    const [t1, t2] = built.teams;
    const x = t1?.members[0]?.entrant_id ?? "";
    const y = t2?.members[0]?.entrant_id ?? "";
    built = runOf(await post(`${run.id}/teams/swap`, { entrant_ids: [x, y] }));
    expect(teamOf(built, x)).toBe(t2?.id);
    expect(built.teams.every((t) => t.formed_by === "crew")).toBe(true);
    const left = built.leftovers[0] ?? "";
    built = runOf(await post(`${run.id}/teams/place`, { entrant_id: left, team_id: t1?.id }));
    expect(built.leftovers).toEqual([]);
    built = runOf(await post(`${run.id}/teams/place`, { entrant_id: left, team_id: null }));
    expect(built.leftovers).toEqual([left]);
    await post(`${run.id}/teams/pin`, { entrant_id: x, pinned: true });
    for (let i = 0; i < 5; i++) {
      built = runOf(await post(`${run.id}/teams/build`, { how: "random" }));
      expect(teamOf(built, x)).toBe(t2?.id);
    }
  });

  test("teams change only until Make the teams; undo it to change them again", async () => {
    const run = await teamRun(4);
    await post(`${run.id}/teams/build`, { how: "random" });
    await post(`${run.id}/steps/make_teams`);
    expect(errorCode(await post(`${run.id}/teams/build`, { how: "random" }))).toBe("teams_made");
    await w.call("mika", "DELETE", `/api/matches/runs/${run.id}/steps/make_teams`);
    expect((await post(`${run.id}/teams/build`, { how: "random" })).statusCode).toBe(200);
  });

  test("Lock refuses a team that sign-up changes emptied after Make the teams", async () => {
    const run = await teamRun(4);
    const built = runOf(await post(`${run.id}/teams/build`, { how: "random" }));
    for (const s of ["make_teams", "announce"]) await post(`${run.id}/steps/${s}`);
    const gone = new Set(
      built.teams[0]?.members.map(
        (m) => built.entrants.find((e) => e.id === m.entrant_id)?.user_id,
      ),
    );
    const synced = await w.internal("PUT", `/internal/matches/runs/${run.id}/entrants`, {
      entrants: players(4).filter((p) => !gone.has(p.user_id)),
    });
    expect(synced.statusCode).toBe(200);
    expect(errorCode(await post(`${run.id}/steps/lock_and_start`))).toBe("teams_incomplete");
  });

  test("Make the teams needs two teams; solo play has none", async () => {
    const run = await teamRun(4);
    expect(errorCode(await post(`${run.id}/steps/make_teams`))).toBe("teams_incomplete");
    const solo = await createRun(w);
    expect(errorCode(await post(`${solo.id}/teams/build`, {}))).toBe("no_teams");
  });

  test("last time's pairs of the same game are offered, never applied by themselves", async () => {
    const first = await teamRun(4);
    const [a, b] = ids(first, ["u_p1", "u_p2"]) as [string, string];
    await post(`${first.id}/keep-apart`, { pairs: [[a, b]] });
    w.now = new Date(w.now.getTime() + 3600_000);
    const next = await teamRun(4);
    expect(next.keep_apart).toEqual([]);
    const maker = json(await w.call("mika", "GET", `/api/matches/runs/${next.id}/team-maker`));
    const [c, d] = ids(next, ["u_p1", "u_p2"]) as [string, string];
    expect(maker.suggested_apart).toEqual([[c, d].sort()]);
    const other = await teamRun(4, { game: { id: null, name: "Other Game" } });
    const none = json(await w.call("mika", "GET", `/api/matches/runs/${other.id}/team-maker`));
    expect(none.suggested_apart).toEqual([]);
  });
});
