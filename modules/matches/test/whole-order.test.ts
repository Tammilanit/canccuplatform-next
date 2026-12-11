// A bracket game posted as a whole finishing order (#1083): tournament's Score ready sends each
// game of a series as all its sides from 1st place down, and matches records it, the core
// deciding from the places the round records (one in a bracket match).
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import {
  DATABASE_URL,
  TRUNCATE,
  createRun,
  errorCode,
  freshDatabase,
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
const nameOf = (run: RunJson, id: string) => run.entrants.find((e) => e.id === id)?.name;
/** A side's lowest player number: the lower one wins every game. */
const rank = (run: RunJson, side: string) => {
  const team = run.teams.find((t) => t.id === side);
  const ids = team ? team.members.map((m) => m.entrant_id) : [side];
  return Math.min(...ids.map((id) => Number(nameOf(run, id)?.replace("Player ", "") ?? 99)));
};

/**
 * Plays the run to its end: each match's games as Score ready sends them (the whole order,
 * winner first), the upset in a series' first game, then Next round until none opens.
 */
async function playToEnd(run: RunJson, bestOf = 1): Promise<RunJson> {
  let r = run;
  for (let round = 0; round < 8 && r.state === "locked"; round++) {
    for (const m of r.matches.filter((x) => x.state !== "scored")) {
      const order = m.sides.map((s) => s.side_id).sort((a, b) => rank(r, a) - rank(r, b));
      for (const s of ["announce", "start", "start_scoring"]) {
        if (m.steps.find((x) => x.step === s)?.state === "pending")
          await post(`${r.id}/matches/${m.id}/steps/${s}`);
      }
      const games = bestOf > 1 ? [[...order].reverse(), order, order] : [];
      for (const result of [...games, order]) {
        const answer = await post(`${r.id}/matches/${m.id}/games`, { result });
        if (errorCode(answer) === "match_decided") break;
        expect(answer.statusCode).toBe(200);
        r = runOf(answer);
      }
      const played = r.matches.find((x) => x.id === m.id);
      expect(played?.winner).toBe(order[0]);
      // matches keeps the order as sent: tournament compares it with its sheet.
      expect(played?.games[0]?.result).toHaveLength(m.sides.length);
      r = runOf(await post(`${r.id}/matches/${m.id}/steps/score_ready`));
    }
    if (r.next_round_open) r = runOf(await post(`${r.id}/rounds`));
    else break;
  }
  return runOf(await post(`${r.id}/steps/score_ready`));
}

describe.skipIf(!DATABASE_URL)("a bracket game as a whole finishing order", () => {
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

  test("single elimination, best of 3 with a best-of-3 final, played to its placements", async () => {
    const run = await createRun(w, {
      mode: "team_best_of_n",
      template: "single_elimination",
      best_of: 3,
      final_best_of: 3,
      entrants: players(4),
    });
    const byUser = (u: string) => run.entrants.find((e) => e.user_id === u)?.id ?? "";
    await post(`${run.id}/seeding`, { side_ids: ["u_p1", "u_p2", "u_p3", "u_p4"].map(byUser) });
    const r = await playToEnd(runOf(await post(`${run.id}/steps/lock_and_start`)), 3);
    expect(r.state).toBe("done");
    expect(r.matches.find((m) => m.label === "Final")?.games).toHaveLength(3);
    expect(r.placements?.map((p) => [nameOf(r, p.side_id), p.place])).toEqual([
      ["Player 1", 1],
      ["Player 2", 2],
      ["Player 3", 3],
      ["Player 4", 3],
    ]);
  });

  test("double elimination of 4 teams of 2, best of 1, played to its champion", async () => {
    const run = await createRun(w, {
      mode: "team_best_of_n",
      team_size: 2,
      template: "double_elimination",
      entrants: players(8),
    });
    await post(`${run.id}/teams/build`, { how: "random" });
    for (const s of ["make_teams", "announce"]) await post(`${run.id}/steps/${s}`);
    const r = await playToEnd(runOf(await post(`${run.id}/steps/lock_and_start`)));
    expect(r.state).toBe("done");
    expect(r.matches).toHaveLength(6);
    const champion = r.placements?.find((p) => p.place === 1);
    expect(champion?.entrant_ids.some((e) => nameOf(r, e) === "Player 1")).toBe(true);
  });

  test("a whole order is refused when it names a side twice or one not in the match", async () => {
    const run = await createRun(w, {
      mode: "team_best_of_n",
      template: "single_elimination",
      entrants: players(4),
    });
    const r = runOf(await post(`${run.id}/steps/lock_and_start`));
    const [m, other] = r.matches;
    const [a = "", b = ""] = m?.sides.map((s) => s.side_id) ?? [];
    for (const s of ["start_scoring"]) await post(`${r.id}/matches/${m?.id ?? ""}/steps/${s}`);
    const path = `${r.id}/matches/${m?.id ?? ""}/games`;
    const stranger = other?.sides[0]?.side_id ?? "";
    for (const result of [[a, a], [a, stranger], [stranger, a], [], [a, b, a]])
      expect(errorCode(await post(path, { result }))).toBe("invalid_request");
    expect(runOf(await post(path, { result: [b, a] })).matches[0]?.winner).toBe(b);
  });
});
