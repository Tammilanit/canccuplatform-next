// Score ready on bracket matches against matches' real rule for a game (#1083): the sheet keeps
// each game as all its sides from 1st down, Score ready sends it so, and the fake matches checks
// it with the core's `record_result`, as matches does. The bug: matches wanted the winner only,
// so every bracket match's Score ready answered 400.
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import {
  DATABASE_URL,
  TRUNCATE,
  createSession,
  freshDatabase,
  json,
  signUp,
  world,
} from "./helpers.js";
import type { World } from "./helpers.js";
import { runOf } from "./scoring-world.js";

let pool: pg.Pool;
let w: World;

const PLAYERS4 = ["p1", "p2", "p3", "p4"];
// The games of the first match, its sides a and b: b wins each series.
const BO1 = (a: string, b: string) => [[b, a]];
const BO3 = (a: string, b: string) => [
  [a, b],
  [b, a],
  [b, a],
];

const CASES = [
  {
    name: "single elimination, best of 1",
    body: { mode: "one_match", template: "single_elimination" },
    players: PLAYERS4,
    games: BO1,
  },
  {
    name: "single elimination, best of 3",
    body: { mode: "team_best_of_n", template: "single_elimination", best_of: 3 },
    players: PLAYERS4,
    games: BO3,
  },
  {
    name: "double elimination, best of 1",
    body: { mode: "team_best_of_n", template: "double_elimination" },
    players: PLAYERS4,
    games: BO1,
  },
  {
    name: "double elimination, best of 3",
    body: { mode: "team_best_of_n", template: "double_elimination", best_of: 3 },
    players: PLAYERS4,
    games: BO3,
  },
  {
    // Two sides: the bracket's one match is its final, played to the final's best of.
    name: "the final, best of 3",
    body: { mode: "team_best_of_n", template: "single_elimination", best_of: 3, final_best_of: 3 },
    players: ["p1", "p2"],
    games: BO3,
  },
];

describe.skipIf(!DATABASE_URL)("a game matches holds as its winner only (#1253)", () => {
  beforeAll(async () => {
    pool = await freshDatabase();
  });
  afterAll(async () => {
    await pool.end();
  });

  test("lands on the series sheet as winner and loser, so the sheet saves it again", async () => {
    await pool.query(TRUNCATE);
    const w = await world(pool);
    const s = await createSession(w, { mode: "team_best_of_n", team_size: 2, best_of: 3 });
    await signUp(w, s.id, "p1", "p2", "p3", "p4");
    w.matches.makeTeams(s.run_id, 2);
    await w.matches.lock(s.run_id);
    const m = w.matches.runs.get(s.run_id)?.matches[0];
    if (m === undefined) throw new Error("no match");
    m.games = [{ number: 1, result: ["tm_2"] }];
    const base = `/api/tournament/sessions/${s.id}/matches/${s.id}-m1/scoring`;
    const sheet = json(await w.call("mika", "GET", base));
    expect(sheet.games).toEqual([["tm_2", "tm_1"]]);
    const next = [...(sheet.games as string[][]), ["tm_1", "tm_2"]];
    expect((await w.call("mika", "PUT", base, { games: next })).statusCode).toBe(200);
  });
});

describe.skipIf(!DATABASE_URL)("Score ready's games meet matches' check of a game", () => {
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

  test.each(CASES)("$name: every game as all its sides, 1st down", async (c) => {
    const s = await createSession(w, c.body);
    await signUp(w, s.id, ...c.players);
    await w.matches.lock(s.run_id, true);
    const run = runOf(w, s);
    const m = run.matches[0];
    if (m === undefined) throw new Error("no match");
    const [a, b] = m.sides.map((x) => x.side_id) as [string, string];
    const base = `/api/tournament/sessions/${s.id}/matches/${m.id}/scoring`;
    const games = c.games(a, b);
    expect((await w.call("mika", "PUT", base, { games })).statusCode).toBe(200);
    const ready = await w.call("mika", "POST", `${base}/ready`, {});
    expect(ready.statusCode, ready.body).toBe(200);
    expect(m.games.map((g) => g.result)).toEqual(games);
    expect(m.winner).toBe(b);
    expect(m.state).toBe("scored");
  });
});
