// A score screen's upload (#1276): our row and file are committed first, `registering`; matches
// hears of it after, in a step keyed by the screen's id that a retry of the upload takes again, and
// a screen that never registers loses its file with the upkeep's file sweep and stays `failed`. No undo runs in matches.
import { readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { withTenant } from "@lanstage/kit";
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { REGISTER_DEADLINE_MS, sweepFiles } from "../src/file-drops.js";
import { DATABASE_URL, TRUNCATE, freshDatabase, world } from "./helpers.js";
import type { World } from "./helpers.js";
import { lockedHeat, png, readerOn, upload } from "./scoring-world.js";

let pool: pg.Pool;
let w: World;

interface ScreenJson {
  id: string;
  source: string;
  state: string;
}
const screenOf = (r: { json: () => unknown }) => (r.json() as { screen: ScreenJson }).screen;
const screensLeft = async () =>
  (await readdir(join(w.deps.filesDir, "demo", "tournament", "screens")).catch(() => [])).length;
const decides = () => w.matches.crewCalls.filter((c) => c.path.endsWith("/decide"));
const sweep = () => withTenant("demo", () => sweepFiles(w.deps));

describe.skipIf(!DATABASE_URL)("a score screen's upload and its registration with matches", () => {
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

  test("the final decide's answer lost: the retry ends the screen saved once, never a 404", async () => {
    const heat = await lockedHeat(w, ["p1", "p2"]);
    const url = `${heat.base}/score-screens?as=crew`;
    w.matches.shots.decideLost = true;
    const first = await upload(w, "mika", url, await png(), "up-lost-decide");
    expect(first.statusCode).toBe(201);
    expect(screenOf(first).state).toBe("registering");
    const again = await upload(w, "mika", url, await png(), "up-lost-decide");
    expect(again.statusCode).toBe(201);
    expect(screenOf(again)).toMatchObject({ id: screenOf(first).id, state: "saved" });
    expect(w.matches.screenshots.map((x) => [x.file, x.state])).toEqual([
      [`tournament/screens/${screenOf(first).id}`, "saved"],
    ]);
    // Both decides carry the screen's key, so matches replays the first; nothing is discarded.
    expect(decides().map((c) => c.body)).toEqual([{ decision: "saved" }, { decision: "saved" }]);
    expect(new Set(decides().map((c) => c.key)).size).toBe(1);
    expect(await screensLeft()).toBe(1);
  });

  test("a retried upload after matches failed gets the same live screen, registered then", async () => {
    const heat = await lockedHeat(w, ["p1", "p2"]);
    const url = `${heat.base}/score-screens?as=crew`;
    w.matches.crewDown = true;
    const first = await upload(w, "mika", url, await png(), "up-matches-down");
    expect(first.statusCode).toBe(201);
    const id = screenOf(first).id;
    expect(screenOf(first).state).toBe("registering");
    const image = await w.call("mika", "GET", `/api/tournament/score-screens/${id}/image`);
    expect(image.statusCode).toBe(200);
    w.matches.crewDown = false;
    const again = await upload(w, "mika", url, await png(), "up-matches-down");
    expect(screenOf(again)).toMatchObject({ id, state: "saved" });
    expect(w.matches.screenshots.map((x) => x.file)).toEqual([`tournament/screens/${id}`]);
    expect(await screensLeft()).toBe(1);
  });

  test("a crew member's screenshot from the hub (as=player) is a player's in matches too", async () => {
    const heat = await lockedHeat(w, ["p1", "mika"]);
    const up = await upload(w, "mika", `${heat.base}/score-screens?as=player`, await png());
    expect(screenOf(up)).toMatchObject({ source: "player", state: "draft" });
    expect(w.matches.screenshots.map((x) => [x.source, x.state])).toEqual([["player", "draft"]]);
    const crewSide = await upload(w, "mika", `${heat.base}/score-screens?as=crew`, await png());
    expect(screenOf(crewSide)).toMatchObject({ source: "crew", state: "saved" });
    expect(w.matches.screenshots.map((x) => x.source)).toEqual(["player", "crew"]);
  });

  test("a screen that never registers loses its file and bytes with the sweep; its row stays failed", async () => {
    const heat = await lockedHeat(w, ["p1", "p2"]);
    w.matches.crewDown = true;
    const up = await upload(w, "mika", `${heat.base}/score-screens?as=crew`, await png());
    const id = screenOf(up).id;
    await sweep();
    expect(await screensLeft()).toBe(1);
    w.now = new Date(w.now.getTime() + REGISTER_DEADLINE_MS + 60_000);
    await sweep();
    expect(await screensLeft()).toBe(0);
    expect(w.reserved).toBe(0);
    expect(
      (await w.call("mika", "GET", `/api/tournament/score-screens/${id}/image`)).statusCode,
    ).toBe(404);
    // Kept for its uploader's next page to say so (#1586), out of the match's screens.
    const kept = await pool.query(`SELECT state, bytes FROM tournament_screens WHERE id = $1`, [
      id,
    ]);
    expect(kept.rows).toEqual([{ state: "failed", bytes: 0 }]);
    w.matches.crewDown = false;
    const sheet = await w.call("sanna", "GET", `${heat.base}/scoring`);
    expect(sheet.json<{ screens: unknown[] }>().screens).toEqual([]);
  });

  test("a crew screen matches already has outlives the sweep; the uploader's next page ends it saved", async () => {
    const heat = await lockedHeat(w, ["p1", "p2"]);
    w.matches.shots.decideLost = true;
    const up = await upload(w, "mika", `${heat.base}/score-screens?as=crew`, await png());
    const id = screenOf(up).id;
    expect(screenOf(up).state).toBe("registering");
    w.now = new Date(w.now.getTime() + REGISTER_DEADLINE_MS + 60_000);
    await sweep();
    // Matches holds it saved: its file stays, and so does our row.
    expect(await screensLeft()).toBe(1);
    // Another crew member's page never takes the uploader's step.
    await w.call("sanna", "GET", `${heat.base}/scoring`);
    expect(decides()).toHaveLength(1);
    const sheet = await w.call("mika", "GET", `${heat.base}/scoring`);
    expect(sheet.statusCode).toBe(200);
    const states = await pool.query(`SELECT state FROM tournament_screens WHERE id = $1`, [id]);
    expect(states.rows).toEqual([{ state: "saved" }]);
    expect(w.matches.screenshots.map((x) => x.state)).toEqual(["saved"]);
    expect(new Set(decides().map((c) => c.key)).size).toBe(1);
    expect(await screensLeft()).toBe(1);
  });

  test("a decide refused once matches has the screenshot keeps the screen and its file, as matches holds it", async () => {
    const heat = await lockedHeat(w, ["p1", "p2"]);
    const url = `${heat.base}/score-screens?as=crew`;
    w.matches.shots.decideLost = true;
    const first = await upload(w, "mika", url, await png(), "up-key-gone");
    // Matches forgot the keys (24 hours on): the decide is new, and the screenshot no draft (404).
    (w.matches.shots as unknown as { keys: Map<string, unknown> }).keys.clear();
    const again = await upload(w, "mika", url, await png(), "up-key-gone");
    expect(again.statusCode).toBe(201);
    // Matches holds it saved: so does our row, which leaves the uploader's retries (#1416).
    expect(screenOf(again)).toMatchObject({ id: screenOf(first).id, state: "saved" });
    expect(w.matches.screenshots.map((x) => x.state)).toEqual(["saved"]);
    expect(await screensLeft()).toBe(1);
  });

  test("a player's screen matches missed is sent again when they open the hub", async () => {
    const heat = await lockedHeat(w, ["p1", "p2"]);
    w.matches.crewDown = true;
    const up = await upload(w, "p1", `${heat.base}/score-screens?as=player`, await png());
    expect(screenOf(up).state).toBe("registering");
    w.matches.crewDown = false;
    const hub = await w.app.inject({
      method: "GET",
      url: "/",
      headers: { host: "demo.test", cookie: "lanstage_session=p1" },
    });
    expect(hub.statusCode).toBe(200);
    const states = await pool.query(`SELECT state FROM tournament_screens WHERE id = $1`, [
      screenOf(up).id,
    ]);
    expect(states.rows).toEqual([{ state: "draft" }]);
    expect(w.matches.screenshots.map((x) => [x.source, x.state])).toEqual([["player", "draft"]]);
  });

  test("a read whose photo file is gone spends none of the day's reads", async () => {
    await readerOn(w);
    const heat = await lockedHeat(w, ["p1", "p2"]);
    const up = await upload(w, "mika", `${heat.base}/score-screens?as=crew`, await png());
    const dir = join(w.deps.filesDir, "demo", "tournament", "screens");
    for (const f of await readdir(dir)) await rm(join(dir, f));
    const read = await w.call(
      "mika",
      "POST",
      `/api/tournament/score-screens/${screenOf(up).id}/read`,
      {},
    );
    expect(read.statusCode).toBe(404);
    expect((await pool.query(`SELECT 1 FROM tournament_reads`)).rowCount).toBe(0);
  });
});
