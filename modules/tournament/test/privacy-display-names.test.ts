// A screenshot name the sheet ties to the person by their display name (#1444): the privacy delete
// decides whose it is per match, by the sheet's own rule, never per session. A same-named walk-in in
// a match the person did not play keeps their name; the person's own match is cleaned when a
// same-named sign-up plays another match of the bracket.
import type pg from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { DATABASE_URL, NAMES, TRUNCATE, createSession, freshDatabase, json, signUp, world } from "./helpers.js"; // prettier-ignore
import type { World } from "./helpers.js";
import { player, png, readerOn, runOf, upload } from "./scoring-world.js";

let pool: pg.Pool;
let w: World;

/** A solo bracket of p1–p4, locked: match 1 is p1 v p2, match 2 is p3 v p4. */
async function bracket() {
  const s = await createSession(w, { mode: "one_match", template: "single_elimination" });
  await signUp(w, s.id, "p1", "p2", "p3", "p4");
  await w.matches.lock(s.run_id, true);
  await readerOn(w);
  const [m1, m2] = runOf(w, s).matches.map((m) => m.id) as [string, string];
  return { s, m1, m2, base: (m: string) => `/api/tournament/sessions/${s.id}/matches/${m}` };
}

/** A crew screen of `match`, read as showing `names`. */
async function readIn(base: string, names: string[]) {
  w.reader.screen = { players: names.map((n, i) => player(n, i + 1)), teams: [] };
  const shot = json(await upload(w, "mika", `${base}/score-screens?as=crew`, await png()))
    .screen as { id: string };
  const read = await w.call("mika", "POST", `/api/tournament/score-screens/${shot.id}/read`, {});
  expect(read.statusCode, read.body).toBe(200);
}

const readNames = async (match: string): Promise<string[]> =>
  (
    (await pool.query(`SELECT read FROM tournament_screens WHERE match_id = $1`, [match]))
      .rows[0] as { read: { players: { name: string }[] } }
  ).read.players.map((p) => p.name);

describe.skipIf(!DATABASE_URL)("the delete's display names, per match", () => {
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
  afterEach(() => {
    for (const k of Object.keys(NAMES)) delete NAMES[k];
  });

  test("a same-named walk-in in a match the person did not play keeps their name", async () => {
    NAMES.p9 = "Player 1";
    const { s, m2, base } = await bracket();
    // p9 walks in to match 2's room (a solo bracket's rooms are all `team:`).
    w.matches.rosters.set(s.run_id, [
      {
        id: "ro_1",
        kind: "lock",
        captured_at: new Date().toISOString(),
        rows: [
          {
            entrant_id: null,
            person: { user_id: "u_p9", discord_user_id: null, name: "Player 1" },
            status: "possible",
            room_key: "team:",
            dwell_seconds: 600,
          },
        ],
      },
    ]);
    await readIn(base(m2), ["Player 1", "Player 4"]);
    // The sheet ties the name to the walk-in: in match 2 they are its only "Player 1".
    const sheet = json(await w.call("mika", "GET", `${base(m2)}/scoring`)) as {
      rows: { key: string; screen_name: string | null }[];
    };
    expect(sheet.rows.find((r) => r.key === "p:u_p9")?.screen_name).toBe("Player 1");
    expect((await w.call("p1", "DELETE", "/api/tournament/me")).statusCode).toBe(204);
    expect(await readNames(m2)).toEqual(["Player 1", "Player 4"]);
  });

  test("the person's own match is cleaned when a same-named sign-up plays another match", async () => {
    NAMES.p3 = "Player 1";
    const { m1, m2, base } = await bracket();
    await readIn(base(m1), ["Player 1", "Player 2"]);
    await readIn(base(m2), ["Player 1", "Player 4"]);
    expect((await w.call("p1", "DELETE", "/api/tournament/me")).statusCode).toBe(204);
    const own = await readNames(m1);
    expect(own).not.toContain("Player 1");
    expect(own).toContain("Player 2");
    // In match 2 the name is p3's, whose it stays.
    expect(await readNames(m2)).toEqual(["Player 1", "Player 4"]);
  });
});
