// Score ready at the desk (contracts/tournament.md, Scoring): a double tap gets the first answer;
// only a refusal from matches takes the published sheet back, a lost answer after matches took it
// does not, even when the first re-reads of the run fail; and a run that cannot be read fresh is never scored from the copy kept here.
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { DATABASE_URL, TRUNCATE, errorCode, freshDatabase, json, world } from "./helpers.js";
import type { World } from "./helpers.js";
import { lockRoster, lockedHeat, sideOf } from "./scoring-world.js";

let pool: pg.Pool;
let w: World;

/** A heat of three, all in the lobby, Player 1 tapped first. */
async function placed() {
  const { s, base } = await lockedHeat(w, ["p1", "p2", "p3"]);
  lockRoster(w, s, ["p1", "p2", "p3"]);
  const put = await w.call("mika", "PUT", `${base}/scoring`, { placed: [sideOf(w, s, "p1")] });
  if (put.statusCode !== 200) throw new Error(`placed: ${put.body}`);
  return { s, base };
}
const ready = (base: string, key?: string) =>
  w.call("mika", "POST", `${base}/scoring/ready`, {}, key === undefined ? {} : { key });
const steps = () => w.matches.crewCalls.filter((c) => c.path.endsWith("steps/score_ready"));
const published = async (base: string) =>
  json(await w.call("mika", "GET", `${base}/scoring`)).published;

describe.skipIf(!DATABASE_URL)("Score ready at the desk", () => {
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

  test("a double tap gets the first answer and presses the step once", async () => {
    const { base } = await placed();
    const first = await ready(base, "ready-tap-0001");
    const second = await ready(base, "ready-tap-0001");
    expect(first.statusCode).toBe(200);
    expect(second.statusCode).toBe(200);
    expect(json(second)).toEqual(json(first));
    expect(steps()).toHaveLength(1);
  });

  test("matches refusing Score ready takes the published sheet back", async () => {
    const { s, base } = await placed();
    w.matches.scoreReadyFault = "refused";
    expect(errorCode(await ready(base))).toBe("not_ready");
    expect(await published(base)).toBe(false);
    const again = await w.call("mika", "PUT", `${base}/scoring`, { placed: [sideOf(w, s, "p2")] });
    expect(again.statusCode).toBe(200);
  });

  test("an answer lost after matches took Score ready keeps the sheet: the result stands", async () => {
    const { s, base } = await placed();
    w.matches.scoreReadyFault = "lost";
    const r = await ready(base);
    expect(r.statusCode).toBe(200);
    expect(json(r).published).toBe(true);
    const results = json(await w.call(null, "GET", `/api/tournament/sessions/${s.id}`)).results as {
      name: string;
      rank: number | null;
    }[];
    expect(results[0]).toMatchObject({ name: "Player 1", rank: 1 });
  });

  test("a lost answer whose first re-reads fail too keeps the sheet once a later read sees it scored", async () => {
    const { base } = await placed();
    w.matches.scoreReadyFault = "lost";
    w.matches.readFailsAfterLost = 2;
    const r = await ready(base);
    expect(r.statusCode).toBe(200);
    expect(json(r).published).toBe(true);
  });

  test("a run that cannot be read fresh is never scored from the copy kept here", async () => {
    const { base } = await placed();
    w.matches.down = true;
    const r0 = await ready(base);
    expect(errorCode(r0)).toBe("matches_unavailable");
    expect(w.matches.crewCalls.filter((c) => c.method === "POST")).toEqual([]);
    w.matches.down = false;
    expect(await published(base)).toBe(false);
  });

  test("a row left out (skip) gets no points row: the published points are the preview's", async () => {
    const { s, base } = await lockedHeat(w, ["p1", "p2", "p3"]);
    lockRoster(w, s, ["p1", "p2", "p3"]);
    const left = `e:${sideOf(w, s, "p3")}`;
    const put = await w.call("mika", "PUT", `${base}/scoring`, {
      placed: [sideOf(w, s, "p1")],
      rows: { [left]: { status: "skip" } },
    });
    expect(put.statusCode).toBe(200);
    const preview = (json(put).rows as { person: { name: string } | null; points: number | null }[])
      .filter((r) => r.points !== null)
      .map((r) => ({ name: r.person?.name, points: r.points }));
    expect(preview.map((r) => r.name)).not.toContain("Player 3");
    expect((await ready(base)).statusCode).toBe(200);
    const { rows } = await pool.query(
      `SELECT name, points FROM tournament_points WHERE session_id = $1 ORDER BY position`,
      [s.id],
    );
    expect(rows).toEqual(expect.arrayContaining(preview));
    expect(rows).toHaveLength(preview.length);
  });
});
