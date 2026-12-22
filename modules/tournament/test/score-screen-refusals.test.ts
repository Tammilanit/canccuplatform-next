// A score screen matches refuses, or one not yet through (#1416): a refused upload's retry answers
// the refusal again, a screen whose decide matches refused takes the state matches holds it in
// (and never holds up another's retry), a match scored while the file is written refuses the
// upload, and a screen still being sent is not read.
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { DATABASE_URL, TRUNCATE, errorCode, freshDatabase, world } from "./helpers.js";
import type { World } from "./helpers.js";
import { lockedHeat, png, readerOn, upload } from "./scoring-world.js";

let pool: pg.Pool;
let w: World;

interface ScreenJson {
  id: string;
  state: string;
}
const screenOf = (r: { json: () => unknown }) => (r.json() as { screen: ScreenJson }).screen;
const stateOf = async (id: string) =>
  (
    (await pool.query(`SELECT state FROM tournament_screens WHERE id = $1`, [id])).rows[0] as
      { state: string } | undefined
  )?.state;
const later = () => {
  w.now = new Date(w.now.getTime() + 1000);
};

describe.skipIf(!DATABASE_URL)("a score screen matches refuses, or not yet through", () => {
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

  test("a refused upload's retry with the same key answers the refusal, not a missing screen", async () => {
    const heat = await lockedHeat(w, ["p1", "p2"]);
    const url = `${heat.base}/score-screens?as=crew`;
    w.matches.crewAnswer = {
      status: 409,
      body: { error: { code: "match_scored", message: "The match is scored." } },
    };
    const first = await upload(w, "mika", url, await png(), "up-refused-1416");
    expect(first.statusCode).toBe(409);
    expect(errorCode(first)).toBe("match_scored");
    const again = await upload(w, "mika", url, await png(), "up-refused-1416");
    expect(again.statusCode).toBe(409);
    expect(errorCode(again)).toBe("match_scored");
    expect(w.matches.screenshots).toHaveLength(0);
  });

  test("a crew screen whose decide matches refused takes matches' state and never holds up another's retry", async () => {
    const heat = await lockedHeat(w, ["p1", "p2"]);
    const url = `${heat.base}/score-screens?as=crew`;
    w.matches.shots.decideRefused = true;
    const refused: string[] = [];
    for (let i = 0; i < 5; i++) {
      later();
      const up = await upload(w, "mika", url, await png());
      expect(up.statusCode).toBe(201);
      refused.push(screenOf(up).id);
    }
    w.matches.shots.decideRefused = false;
    // In matches, each is a draft the decide left as it was: so is ours.
    for (const id of refused) expect(await stateOf(id)).toBe("draft");
    later();
    w.matches.crewDown = true;
    const late = screenOf(await upload(w, "mika", url, await png()));
    expect(late.state).toBe("registering");
    w.matches.crewDown = false;
    expect((await w.call("mika", "GET", `${heat.base}/scoring`)).statusCode).toBe(200);
    expect(await stateOf(late.id)).toBe("saved");
  });

  test("a match scored while the screen's file is written refuses the upload; nothing reaches matches", async () => {
    const heat = await lockedHeat(w, ["p1", "p2"]);
    const reserve = w.deps.storage.reserve.bind(w.deps.storage);
    w.deps.storage.reserve = async (bytes) => {
      const run = w.matches.runs.get(heat.s.run_id);
      for (const m of run?.matches ?? []) m.state = "scored";
      await reserve(bytes);
    };
    const up = await upload(w, "mika", `${heat.base}/score-screens?as=crew`, await png());
    expect(up.statusCode).toBe(409);
    expect(errorCode(up)).toBe("match_scored");
    expect((await pool.query(`SELECT 1 FROM tournament_screens`)).rowCount).toBe(0);
    expect(w.matches.screenshots).toHaveLength(0);
  });

  test("a screen still being sent to matches is not read: no read is spent", async () => {
    await readerOn(w);
    const heat = await lockedHeat(w, ["p1", "p2"]);
    w.matches.crewDown = true;
    const up = screenOf(await upload(w, "mika", `${heat.base}/score-screens?as=crew`, await png()));
    expect(up.state).toBe("registering");
    const read = await w.call("mika", "POST", `/api/tournament/score-screens/${up.id}/read`, {});
    expect(read.statusCode).toBe(409);
    expect(errorCode(read)).toBe("screen_registering");
    expect(w.reader.sent).toHaveLength(0);
    expect((await pool.query(`SELECT 1 FROM tournament_reads`)).rowCount).toBe(0);
  });

  test("a screen that goes while it is read answers 404, not a server error", async () => {
    await readerOn(w);
    const heat = await lockedHeat(w, ["p1", "p2"]);
    const up = screenOf(await upload(w, "mika", `${heat.base}/score-screens?as=crew`, await png()));
    const readerFor = w.deps.readerFor;
    w.deps.readerFor = (key) => ({
      scoreScreen: async (image, type, game) => {
        await pool.query(`DELETE FROM tournament_screens WHERE id = $1`, [up.id]);
        return readerFor(key).scoreScreen(image, type, game);
      },
    });
    const read = await w.call("mika", "POST", `/api/tournament/score-screens/${up.id}/read`, {});
    expect(read.statusCode).toBe(404);
  });
});
