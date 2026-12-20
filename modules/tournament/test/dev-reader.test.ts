// Readable generated score screens and the dev reader that knows them (test harness H3, #1040):
// the simulator's drawn shot is registered by the hash of the stored copy, and the dev reader
// answers it; an unknown picture goes to the real reader, or is unreadable without a key.
import { withTenant } from "@lanstage/kit";
import type pg from "pg";
import sharp from "sharp";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { DevReader } from "../src/dev-reader.js";
import { drawScoreScreen, readingOf, sendSimShot, svgOf } from "../src/sim-shot.js";
import type { ShotRoutes } from "../src/sim-shot.js";
import { DEMO_SCREEN } from "../src/fake-reader.js";
import { deleteRunRows, ownResidue } from "../src/test-cleanup/own.js";
import type { TestScope } from "../src/test-cleanup/scope.js";
import {
  DATABASE_URL,
  TRUNCATE,
  errorCode,
  freshDatabase,
  json,
  nameOf,
  world,
} from "./helpers.js";
import type { World } from "./helpers.js";
import { lockedHeat, png, readerOn, runOf, upload } from "./scoring-world.js";

let pool: pg.Pool;
let w: World;

type ScreenJson = { id: string; read: unknown; url: string; state: string };
type RowJson = { key: string; screen_name: string | null; open: boolean; person: unknown };

const read = (id: string) => w.call("mika", "POST", `/api/tournament/score-screens/${id}/read`, {});

/** The lead turns the reader on; no key is set. */
async function readerOnWithoutKey() {
  const on = await w.call("lead", "PUT", "/api/tournament/reader", { enabled: true });
  expect(on.statusCode).toBe(200);
}

/** The simulator's routes as the crew (`mika`): the upload and the stored copy back. */
const crewRoutes = (base: string): ShotRoutes => ({
  upload: async (image) => {
    const r = await upload(w, "mika", `${base}/score-screens?as=crew`, image);
    if (r.statusCode !== 201) throw new Error(`upload: ${r.body}`);
    return (json(r).screen as ScreenJson).id;
  },
  stored: async (id) => {
    const r = await w.call("mika", "GET", `/api/tournament/score-screens/${id}/image`);
    return r.rawPayload;
  },
});

const sheetOf = async (base: string) => {
  const v = json(await w.call("mika", "GET", `${base}/scoring`));
  return v as { rows: RowJson[]; warnings: string[] };
};

describe.skipIf(!DATABASE_URL)("readable generated score screens", () => {
  beforeAll(async () => {
    pool = await freshDatabase();
  });
  afterAll(async () => {
    await pool.end();
  });
  beforeEach(async () => {
    await pool.query(TRUNCATE);
    w = await world(pool);
    w.deps.devReader = new DevReader(w.deps.db, w.reader.for);
    w.deps.readerFor = w.deps.devReader.for;
  });

  test("a drawn score screen is a picture of its reading, unique on every draw", async () => {
    const reading = readingOf([
      { name: "Alpha", players: ["NOVA_x"] },
      { name: "Bravo", players: ["kest.rel"] },
    ]);
    const a = await drawScoreScreen("Demo Game", reading);
    const b = await drawScoreScreen("Demo Game", reading);
    const meta = await sharp(a).metadata();
    expect(meta.format).toBe("png");
    expect(meta.width).toBeGreaterThanOrEqual(1280);
    expect(a.equals(b)).toBe(false);
    const blurred = await drawScoreScreen("Demo Game", null);
    expect((await sharp(blurred).metadata()).format).toBe("png");
  });

  test("readingOf: places by side order, names as given, teams scored; a stranger unlinked", () => {
    const solo = readingOf([
      { name: "Player 1", players: ["Player 1"] },
      { name: "Player 2", players: ["Player 2"] },
    ]);
    expect(solo.teams).toEqual([]);
    expect(solo.players.map((p) => [p.name, p.place, p.team])).toEqual([
      ["Player 1", 1, null],
      ["Player 2", 2, null],
    ]);
    expect(solo.players[0]?.stats.kills).toBeGreaterThan(solo.players[1]?.stats.kills ?? 0);
    const teams = readingOf(
      [
        { name: "Reds", players: ["a", "b"] },
        { name: "Blues", players: ["c", "d"] },
      ],
      { stranger: "Ghost_77" },
    );
    expect(teams.teams.map((t) => [t.name, t.place])).toEqual([
      ["Reds", 1],
      ["Blues", 2],
    ]);
    expect(teams.players.map((p) => p.team)).toEqual(["Reds", "Reds", "Blues", "Blues", null]);
    expect(teams.players.at(-1)).toMatchObject({ name: "Ghost_77", place: null });
  });

  test("the simulator's shot reads as registered, without a key", async () => {
    const { s, base } = await lockedHeat(w, ["p1", "p2", "p3"]);
    await readerOnWithoutKey();
    const reading = readingOf(
      ["p2", "p1", "p3"].map((p) => ({ name: nameOf(p), players: [nameOf(p)] })),
    );
    const id = await sendSimShot(w.deps.db, crewRoutes(base), {
      tenant: "demo",
      session: s.id,
      game: "Demo Game",
      reading,
    });
    const r = await read(id);
    expect(r.statusCode).toBe(200);
    expect((json(r).screen as ScreenJson).read).toEqual(reading);
    // No key, so nothing reached a real reader.
    expect(w.reader.sent).toEqual([]);
    const sheet = await sheetOf(base);
    expect(sheet.rows.filter((x) => x.open)).toEqual([]);
    expect(sheet.rows.map((x) => x.screen_name).sort()).toEqual([
      "Player 1",
      "Player 2",
      "Player 3",
    ]);
  });

  test("the unreadable shot and the unlinked name are left to the crew", async () => {
    const { s, base } = await lockedHeat(w, ["p1", "p2"]);
    await readerOnWithoutKey();
    const blurred = await sendSimShot(w.deps.db, crewRoutes(base), {
      tenant: "demo",
      session: s.id,
      game: "Demo Game",
      reading: null,
    });
    const r = await read(blurred);
    expect(json(r).error).toMatchObject({ code: "reader_failed", reason: "unreadable" });
    expect((await sheetOf(base)).warnings).toContain("no_screenshot");

    const reading = readingOf(
      ["p1", "p2"].map((p) => ({ name: nameOf(p), players: [nameOf(p)] })),
      { stranger: "Ghost_77" },
    );
    const id = await sendSimShot(w.deps.db, crewRoutes(base), {
      tenant: "demo",
      session: s.id,
      game: "Demo Game",
      reading,
    });
    expect((await read(id)).statusCode).toBe(200);
    const open = (await sheetOf(base)).rows.filter((x) => x.open);
    expect(open).toMatchObject([{ key: "s:ghost_77", screen_name: "Ghost_77", person: null }]);
  });

  test("an unknown picture goes to the real reader with the key, else it is unreadable", async () => {
    const { base } = await lockedHeat(w, ["p1", "p2"]);
    await readerOnWithoutKey();
    const up = await upload(w, "mika", `${base}/score-screens?as=crew`, await png());
    const id = (json(up).screen as ScreenJson).id;
    const none = await read(id);
    expect(json(none).error).toMatchObject({ code: "reader_failed", reason: "unreadable" });
    expect(w.reader.sent).toEqual([]);

    await readerOn(w);
    const real = await read(id);
    expect((json(real).screen as ScreenJson).read).toEqual(DEMO_SCREEN);
    expect(w.reader.sent).toHaveLength(1);
  });

  test("outside the dev reader the reader still needs a key", async () => {
    delete w.deps.devReader;
    const { base } = await lockedHeat(w, ["p1", "p2"]);
    await readerOnWithoutKey();
    const up = await upload(w, "mika", `${base}/score-screens?as=crew`, await png());
    expect(errorCode(await read((json(up).screen as ScreenJson).id))).toBe("reader_off");
  });

  test("the hub's sample shot of the player's own match reads as their match", async () => {
    const { s, base } = await lockedHeat(w, ["p1", "p2", "p3"]);
    await readerOnWithoutKey();
    const hub = await w.app.inject({
      method: "GET",
      url: "/",
      headers: { host: "demo.test", cookie: "lanstage_session=p1" },
    });
    expect(hub.body).toContain(`href="/tournament/sessions/${s.id}/sample-shot"`);

    const sample = await w.app.inject({
      method: "GET",
      url: `/sessions/${s.id}/sample-shot`,
      headers: { host: "demo.test", cookie: "lanstage_session=p1" },
    });
    expect(sample.statusCode).toBe(200);
    expect(sample.headers["content-type"]).toBe("image/png");
    expect(sample.headers["content-disposition"]).toContain("attachment");

    // The player sends the very file they downloaded; its stored copy is the one registered.
    const sent = await upload(w, "p1", `${base}/score-screens?as=player`, sample.rawPayload);
    const id = (json(sent).screen as ScreenJson).id;
    await w.call("mika", "POST", `/api/tournament/score-screens/${id}/decide`, {
      decision: "saved",
    });
    const r = await read(id);
    const got = (json(r).screen as { read: { players: { name: string }[] } }).read;
    expect(got.players.map((p) => p.name).sort()).toEqual(["Player 1", "Player 2", "Player 3"]);
  });

  test("no sample shot without the dev reader, or for someone not in a match", async () => {
    const { s } = await lockedHeat(w, ["p1", "p2"]);
    const get = (who: string) =>
      w.app.inject({
        method: "GET",
        url: `/sessions/${s.id}/sample-shot`,
        headers: { host: "demo.test", cookie: `lanstage_session=${who}` },
      });
    expect((await get("p9")).statusCode).toBe(404);
    delete w.deps.devReader;
    expect((await get("p1")).statusCode).toBe(404);
    const hub = await w.app.inject({
      method: "GET",
      url: "/",
      headers: { host: "demo.test", cookie: "lanstage_session=p1" },
    });
    expect(hub.body).not.toContain("sample-shot");
  });

  test("the hub offers no sample link where the player has no match in play", async () => {
    const { s } = await lockedHeat(w, ["p1", "p2"]);
    const hub = () =>
      w.app.inject({
        method: "GET",
        url: "/",
        headers: { host: "demo.test", cookie: "lanstage_session=p1" },
      });
    expect((await hub()).body).toContain("sample-shot");
    // Between matches: nothing of theirs is in play, so the link would only lead to a 404.
    const run = structuredClone(runOf(w, s));
    for (const m of run.matches) m.state = "scored";
    await withTenant("demo", () =>
      pool.query(`UPDATE tournament_sessions SET run = $2 WHERE id = $1`, [
        s.id,
        JSON.stringify(run),
      ]),
    );
    const after = await hub();
    expect(after.body).toContain("Send the score screen");
    expect(after.body).not.toContain("sample-shot");
  });

  test("a large field is drawn in columns, never in text under 16 px", () => {
    const sides = Array.from({ length: 48 }, (_, i) => ({
      name: `P${String(i)}`,
      players: [`Player ${String(i)}`],
    }));
    const svg = svgOf("Demo Game", readingOf(sides));
    const sizes = [...svg.matchAll(/font-size="(\d+)"/g)].map((m) => Number(m[1]));
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(16);
    const ys = [...svg.matchAll(/<text x="\d+" y="(\d+)"/g)].map((m) => Number(m[1]));
    expect(Math.max(...ys)).toBeLessThanOrEqual(720);
    const xs = new Set([...svg.matchAll(/<text x="(\d+)"/g)].map((m) => Number(m[1])));
    expect(xs.size).toBeGreaterThan(4);
  });

  test("the test-run cleanup takes the run's registered shots", async () => {
    const { s, base } = await lockedHeat(w, ["p1", "p2"]);
    await sendSimShot(w.deps.db, crewRoutes(base), {
      tenant: "demo",
      session: s.id,
      game: "Demo Game",
      reading: null,
    });
    const scope = {
      tournament_id: "t_none",
      session_ids: [s.id],
      sim_user_ids: [],
    } as unknown as TestScope;
    const tenant = <T>(fn: () => Promise<T>) => withTenant("demo", fn);
    expect(await tenant(() => ownResidue(w.deps, scope))).toMatchObject({
      tournament_dev_readings: 1,
    });
    expect(await tenant(() => deleteRunRows(w.deps, scope))).toMatchObject({
      tournament_dev_readings: 1,
    });
    expect(await tenant(() => ownResidue(w.deps, scope))).not.toHaveProperty(
      "tournament_dev_readings",
    );
  });
});
