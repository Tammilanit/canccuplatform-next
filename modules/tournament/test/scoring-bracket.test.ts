// A bracket match scored from its own scoring page: its games and its own Score ready go to
// matches, and its reveal carries the winner and the awards given in it (design section 6).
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

describe.skipIf(!DATABASE_URL)("scoring a bracket match", () => {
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

  test("its games and its own Score ready; the reveal names the winner and the awards", async () => {
    const s = await createSession(w, { mode: "one_match", template: "single_elimination" });
    await signUp(w, s.id, "p1", "p2", "p3", "p4");
    await w.matches.lock(s.run_id, true);
    const run = runOf(w, s);
    const m = run.matches[0];
    if (m === undefined) throw new Error("no match");
    const [a, b] = m.sides.map((x) => x.side_id) as [string, string];
    const base = `/api/tournament/sessions/${s.id}/matches/${m.id}/scoring`;
    const sheet = json(
      await w.call("mika", "PUT", base, {
        games: [[b, a]],
        awards: [{ key: `e:${b}`, award_id: null, name: "Best play", points: 1 }],
      }),
    );
    expect(sheet.match).toMatchObject({ id: m.id, kind: "series" });
    // A bracket's season places come at its end: until then the preview counts took part.
    expect(
      (sheet.rows as { key: string; points: number }[]).find((r) => r.key === `e:${b}`)?.points,
    ).toBe(2);
    expect((await w.call("mika", "POST", `${base}/ready`, {})).statusCode).toBe(200);
    expect(w.matches.crewCalls.filter((c) => c.method === "POST").map((c) => c.path)).toEqual([
      `${run.id}/matches/${m.id}/games`,
      `${run.id}/matches/${m.id}/steps/score_ready`,
    ]);
    const reveal = w.typed("tournament.result.revealed")[0]?.data;
    expect(reveal).toMatchObject({
      match_id: m.id,
      results: [
        { rank: 1, name: m.sides[1]?.name },
        { rank: 2, name: m.sides[0]?.name },
      ],
      awards: [
        {
          name: "Best play",
          points: 1,
          person: { user_id: run.entrants.find((e) => e.id === b)?.user_id },
        },
      ],
      moves: [],
    });
  });

  test("a failed Score ready, a take-back and a second Score ready never leave matches with a game the sheet dropped", async () => {
    const s = await createSession(w, { mode: "one_match", template: "single_elimination" });
    await signUp(w, s.id, "p1", "p2", "p3", "p4");
    await w.matches.lock(s.run_id, true);
    const m = runOf(w, s).matches[0];
    if (m === undefined) throw new Error("no match");
    const [a, b] = m.sides.map((x) => x.side_id) as [string, string];
    const base = `/api/tournament/sessions/${s.id}/matches/${m.id}/scoring`;
    await w.call("mika", "PUT", base, {
      games: [
        [a, b],
        [b, a],
      ],
    });
    w.matches.failScoreReady = true;
    expect((await w.call("mika", "POST", `${base}/ready`, {})).statusCode).toBe(502);
    // Take back the last game: matches still holds both.
    await w.call("mika", "PUT", base, { games: [[a, b]] });
    const again = await w.call("mika", "POST", `${base}/ready`, {});
    expect(again.statusCode).toBe(409);
    expect(json(again).error).toMatchObject({ code: "games_held" });
    // Emptied stays empty: it is not refilled from matches.
    await w.call("mika", "PUT", base, { games: [] });
    expect((json(await w.call("mika", "GET", base)).games as unknown[]).length).toBe(0);
  });
});
