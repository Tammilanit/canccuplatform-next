// A screenshot name the sheet ties to the person by their display name (#1444): the privacy delete
// decides whose it is per match, by the sheet's own rule, never per session. A same-named walk-in in
// a match the person did not play keeps their name; the person's own match is cleaned when a
// same-named sign-up plays another match of the bracket. A match's people include the walk-ins its
// published sheet scored: one with the person's name leaves it unclear, so the name stays; a scored
// walk-in's own name goes in a match they were no entrant of.
import type pg from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { DATABASE_URL, NAMES, TRUNCATE, createSession, freshDatabase, json, signUp, world } from "./helpers.js"; // prettier-ignore
import type { SessionJson, World } from "./helpers.js";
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

/** p9 walks in to the bracket's rooms (a solo bracket's rooms are all `team:`), named `name`. */
function walkIn(run: string, name: string) {
  w.matches.rosters.set(run, [
    {
      id: "ro_1",
      kind: "lock",
      captured_at: new Date().toISOString(),
      rows: [
        {
          entrant_id: null,
          person: { user_id: "u_p9", discord_user_id: null, name },
          status: "possible",
          room_key: "team:",
          dwell_seconds: 600,
        },
      ],
    },
  ]);
}

/**
 * `match`'s sheet scores p9 as a walk-in beside its two sides and is published (Score ready);
 * `skip` are rows the game master skips.
 */
async function scoreWalkIn(base: string, match: string, s: SessionJson, skip: string[] = []) {
  const m = runOf(w, s).matches.find((x) => x.id === match);
  const sides = (m?.sides ?? []).map((x) => x.side_id);
  // The sides played too: one a screenshot does not show would otherwise wait for a decision.
  const marks: Record<string, { status: string }> = {};
  for (const k of ["p:u_p9", ...sides.map((x) => `e:${x}`)]) marks[k] = { status: "played" };
  for (const k of skip) marks[k] = { status: "skip" };
  const put = await w.call("mika", "PUT", `${base}/scoring`, { rows: marks, games: [sides] });
  expect(put.statusCode, put.body).toBe(200);
  const ready = await w.call("mika", "POST", `${base}/scoring/ready`, {});
  expect(ready.statusCode, ready.body).toBe(200);
  const { rows } = await pool.query(`SELECT published FROM tournament_sheets WHERE match_id = $1`, [match]); // prettier-ignore
  const published = (rows[0] as { published: { rows: { key: string }[] } | null }).published;
  expect(published?.rows.map((r) => r.key)).toContain("p:u_p9");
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
    delete NAMES.p3;
    delete NAMES.p9;
  });

  test("a same-named walk-in in a match the person did not play keeps their name", async () => {
    NAMES.p9 = "Player 1";
    const { s, m2, base } = await bracket();
    walkIn(s.run_id, "Player 1");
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

  test("a same-named walk-in the person's own published sheet scored keeps the name: whose is unclear", async () => {
    NAMES.p9 = "Player 1";
    const { s, m1, base } = await bracket();
    walkIn(s.run_id, "Player 1");
    await readIn(base(m1), ["Player 1", "Player 2"]);
    // Two of the match's people are "Player 1": the sheet asks whose the name is, and is told to
    // skip it.
    await scoreWalkIn(base(m1), m1, s, ["s:player 1"]);
    expect((await w.call("p1", "DELETE", "/api/tournament/me")).statusCode).toBe(204);
    // The delete, by the same rule, cannot say the name is p1's.
    expect(await readNames(m1)).toEqual(["Player 1", "Player 2"]);
  });

  test("the person's match is cleaned while its side event has not reached the module (#1471)", async () => {
    const { s, m1, base } = await bracket();
    await readIn(base(m1), ["Player 1", "Player 2"]);
    // The stored run is behind matches: match 1's sides are not in it yet, as the sheet's live run has them.
    const stored = structuredClone(runOf(w, s));
    for (const m of stored.matches) if (m.id === m1) m.sides = [];
    await pool.query(`UPDATE tournament_sessions SET run = $2 WHERE id = $1`, [s.id, JSON.stringify(stored)]); // prettier-ignore
    expect((await w.call("p1", "DELETE", "/api/tournament/me")).statusCode).toBe(204);
    const own = await readNames(m1);
    expect(own[0]).toMatch(/^Removed player \d+$/);
    expect(own[1]).toBe("Player 2");
  });

  test("the stored run counts when matches answers an older revision of it (#1471)", async () => {
    const { s, m1, base } = await bracket();
    await readIn(base(m1), ["Player 1", "Player 2"]);
    // A run event stored revision R, with match 1's sides; matches still answers R−1, without them.
    const { rows } = await pool.query(`SELECT run FROM tournament_sessions WHERE id = $1`, [s.id]);
    const stored = (rows[0] as { run: { revision: number } }).run;
    const older = structuredClone(runOf(w, s));
    older.revision = stored.revision - 1;
    for (const m of older.matches) if (m.id === m1) m.sides = [];
    w.matches.runs.set(s.run_id, older);
    expect((await w.call("p1", "DELETE", "/api/tournament/me")).statusCode).toBe(204);
    const own = await readNames(m1);
    expect(own[0]).toMatch(/^Removed player \d+$/);
    expect(own[1]).toBe("Player 2");
  });

  test("a scored walk-in's name goes in a match they were no entrant of", async () => {
    const { s, m2, base } = await bracket();
    walkIn(s.run_id, "Player 9");
    await readIn(base(m2), ["Player 9", "Player 4"]);
    await scoreWalkIn(base(m2), m2, s);
    expect((await w.call("p9", "DELETE", "/api/tournament/me")).statusCode).toBe(204);
    const names = await readNames(m2);
    expect(names[0]).toMatch(/^Removed player \d+$/);
    expect(names[1]).toBe("Player 4");
  });
});
