// Once a match is scored its score screens change nothing (#1207): a read would spend one of the
// day's paid reads on a draft that can no longer change the result, and a decision would move a
// screenshot under a result that is already set. Both refuse with 409 `match_scored`.
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { DATABASE_URL, TRUNCATE, errorCode, freshDatabase, json, world } from "./helpers.js";
import type { World } from "./helpers.js";
import { lockedHeat, png, readerOn, sideOf, upload } from "./scoring-world.js";

let pool: pg.Pool;
let w: World;

/** A locked heat with one score screen sent by `who` (`mika` is crew, `p1` a player). */
async function heatWithScreen(who: string) {
  const heat = await lockedHeat(w, ["p1", "p2", "p3"]);
  const up = await upload(w, who, `${heat.base}/score-screens`, await png());
  if (up.statusCode !== 201) throw new Error(`upload: ${up.body}`);
  return { ...heat, id: (json(up).screen as { id: string }).id };
}

async function scoreReady(heat: Awaited<ReturnType<typeof heatWithScreen>>): Promise<void> {
  const placed = await w.call("mika", "PUT", `${heat.base}/scoring`, {
    placed: ["p1", "p2", "p3"].map((p) => sideOf(w, heat.s, p)),
  });
  if (placed.statusCode !== 200) throw new Error(`placed: ${placed.body}`);
  const ready = await w.call("mika", "POST", `${heat.base}/scoring/ready`, {});
  if (ready.statusCode !== 200) throw new Error(`ready: ${ready.body}`);
}

const read = (id: string) => w.call("mika", "POST", `/api/tournament/score-screens/${id}/read`, {});
const decide = (id: string, decision: string) =>
  w.call("mika", "POST", `/api/tournament/score-screens/${id}/decide`, { decision });

describe.skipIf(!DATABASE_URL)("a score screen of a scored match", () => {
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

  test("a read after Score ready: 409 match_scored, the reader is never called, no read counted", async () => {
    await readerOn(w);
    const heat = await heatWithScreen("mika");
    await scoreReady(heat);
    const res = await read(heat.id);
    expect(res.statusCode).toBe(409);
    expect(errorCode(res)).toBe("match_scored");
    expect(w.reader.sent).toHaveLength(0);
    expect(json(await w.call("mika", "GET", "/api/tournament/reader")).reads_today).toBe(0);
    expect((await pool.query(`SELECT 1 FROM tournament_reads`)).rowCount).toBe(0);
  });

  test("a decide after Score ready: 409 match_scored, the draft stays a draft in both places", async () => {
    const heat = await heatWithScreen("p1");
    await scoreReady(heat);
    for (const decision of ["saved", "discarded"]) {
      const res = await decide(heat.id, decision);
      expect(res.statusCode).toBe(409);
      expect(errorCode(res)).toBe("match_scored");
    }
    expect(w.matches.screenshots.map((x) => x.state)).toEqual(["draft"]);
    const row = await pool.query<{ state: string }>(`SELECT state FROM tournament_screens`);
    expect(row.rows.map((x) => x.state)).toEqual(["draft"]);
  });

  test("the scoring page offers Read and the decision until Score ready, then neither", async () => {
    await readerOn(w);
    const heat = await heatWithScreen("p1");
    await upload(w, "mika", `${heat.base}/score-screens`, await png());
    const scoringPage = async () =>
      (
        await w.app.inject({
          method: "GET",
          url: `/crew/sessions/${heat.s.id}/score/${heat.match}`,
          headers: { host: "demo.test", cookie: "lanstage_session=mika" },
        })
      ).body;
    const before = await scoringPage();
    expect(before).toContain('name="op" value="read"');
    expect(before).toContain('name="op" value="decide"');
    await scoreReady(heat);
    const after = await scoringPage();
    expect(after).not.toContain('name="op" value="read"');
    expect(after).not.toContain('name="op" value="decide"');
  });

  test("before Score ready a read and a decide work as before", async () => {
    await readerOn(w);
    const heat = await heatWithScreen("p1");
    expect((await read(heat.id)).statusCode).toBe(200);
    expect(w.reader.sent).toHaveLength(1);
    const added = await decide(heat.id, "saved");
    expect(added.statusCode).toBe(200);
    expect(json(added).screen).toMatchObject({ state: "saved" });
    expect(w.matches.screenshots.map((x) => x.state)).toEqual(["saved"]);
  });
});
