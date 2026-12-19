// The demo cup's seed keeps to its own work (#1053): it finds its tournaments by the mark it left
// on them, never by name; `force` tells the screens the standings moved, as the crew's changes do;
// matches hears of the old runs only once the cup's change is committed; and a crew change counts
// as one even after the person's data was erased.
import { fileURLToPath } from "node:url";
import { withTenant } from "@lanstage/kit";
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { type Cup, HAND_MADE, demoCup, seedDemoCup } from "../src/dev-seed.js";
import { DATABASE_URL, TRUNCATE, at, freshDatabase, json, world, type World } from "./helpers.js";

let pool: pg.Pool;
let w: World;
let cup: Cup;
const DEMO = fileURLToPath(new URL("../../../events/demo", import.meta.url));
const ZONE = "Europe/Helsinki";
const DAY = 24 * 60;

const seed = (force = false) =>
  withTenant("demo", () => seedDemoCup(w.deps, "demo", cup, ZONE, force));

type Row = Record<string, unknown>;

async function sessions(tournament: string): Promise<Row[]> {
  const r = await w.call(null, "GET", `/api/tournament/sessions?tournament_id=${tournament}`);
  return json(r).sessions as Row[];
}

async function tournaments(): Promise<Row[]> {
  return json(await w.call(null, "GET", "/api/tournament/tournaments")).tournaments as Row[];
}

/** The lead's own tournament with the demo cup's name, one session and a settings change. */
async function crewNamesake(): Promise<string> {
  const made = await w.call("lead", "POST", "/api/tournament/tournaments", {
    name: "Demo Game Cup",
  });
  expect(made.statusCode).toBe(201);
  const id = (json(made).tournament as Row).id as string;
  const added = await w.call("lead", "POST", "/api/tournament/sessions", {
    tournament_id: id,
    game: { id: "g_demo", name: "Crew Game" },
    starts_at: at(90).toISOString(),
    mode: "one_match",
  });
  expect(added.statusCode).toBe(201);
  const changed = await w.call("lead", "PATCH", `/api/tournament/tournaments/${id}`, {
    settings: { final_size: 8 },
  });
  expect(changed.statusCode).toBe(200);
  return id;
}

const seeded = async (): Promise<string> =>
  (await tournaments()).find((t) => t.name === "Demo Game Cup")?.id as string;

describe.skipIf(!DATABASE_URL)("the demo cup keeps to its own", () => {
  beforeAll(async () => {
    pool = await freshDatabase();
    cup = await demoCup(DEMO);
  });
  afterAll(async () => {
    await pool.end();
  });
  beforeEach(async () => {
    await pool.query(TRUNCATE);
    w = await world(pool);
  });

  test("a crew tournament with the cup's name is left untouched, made first or later", async () => {
    const before = await crewNamesake();
    const theirs = await sessions(before);
    expect(await seed()).toEqual(["made Demo Game Cup with 3 sessions"]);
    const demo = (await tournaments()).find((t) => t.id !== before)?.id as string;
    expect(await sessions(demo)).toHaveLength(3);
    const after = await crewNamesake();
    const later = await sessions(after);

    w.now = at(DAY);
    expect(await seed()).toEqual(["moved Demo Game Cup's 3 sessions to today and tomorrow"]);
    expect(await seed(true)).toEqual(["restored Demo Game Cup with 3 sessions"]);
    expect(await sessions(before)).toEqual(theirs);
    expect(await sessions(after)).toEqual(later);
    const crew = (await tournaments()).filter((t) => t.id !== demo);
    expect(crew.map((t) => (t.settings as Row).final_size)).toEqual([8, 8]);
    const removed = w.typed("tournament.session.removed").map((e) => e.data.session_id);
    expect(removed).not.toContain(theirs[0]?.id);
    expect(removed).not.toContain(later[0]?.id);
  });

  test("a cup seeded before the mark is taken over, never the crew's namesake", async () => {
    await seed();
    const demo = await seeded();
    // The cup as the seed left it before #1053: no mark.
    await withTenant("demo", () =>
      pool.query(`UPDATE tournament_tournaments SET demo_key = NULL WHERE id = $1`, [demo]),
    );
    const crew = await crewNamesake();
    const theirs = await sessions(crew);
    w.now = at(DAY);
    expect(await seed()).toEqual(["moved Demo Game Cup's 3 sessions to today and tomorrow"]);
    expect((await sessions(demo)).map((s) => s.starts_at)).toContain(at(DAY + 30).toISOString());
    expect(await sessions(crew)).toEqual(theirs);
    expect(await tournaments()).toHaveLength(2);
  });

  test("a default tournament the crew renamed to the cup's name is never taken over", async () => {
    const added = await w.call("lead", "POST", "/api/tournament/sessions", {
      game: { id: "g_demo", name: "Crew Game" },
      starts_at: at(90).toISOString(),
      mode: "one_match",
    });
    expect(added.statusCode).toBe(201);
    const [def] = await tournaments();
    const id = (def as Row).id as string;
    const renamed = await w.call("lead", "PATCH", `/api/tournament/tournaments/${id}`, {
      name: "Demo Game Cup",
    });
    expect(renamed.statusCode).toBe(200);
    const theirs = await sessions(id);

    expect(await seed()).toEqual(["made Demo Game Cup with 3 sessions"]);
    expect(await seed(true)).toEqual(["restored Demo Game Cup with 3 sessions"]);
    expect(await sessions(id)).toEqual(theirs);
    expect(await tournaments()).toHaveLength(2);
  });

  test("force after a finished session: a new leaderboard version, and the screens hear it", async () => {
    await seed();
    const demo = await seeded();
    const last = (await sessions(demo))[2] as Row;
    await pool.query(`UPDATE tournament_sessions SET status = 'finished' WHERE id = $1`, [last.id]);
    await pool.query(
      `INSERT INTO tournament_points (tenant_id, session_id, position, user_id, name, rank, side_name, points_placing, points)
       VALUES ('demo', $1, 1, 'u_p1', 'Player One', 1, 'Player One', 10, 10)`,
      [last.id],
    );
    const version = async (): Promise<number> => {
      const { rows } = await pool.query<{ leaderboard_version: number }>(
        `SELECT leaderboard_version FROM tournament_tournaments WHERE id = $1`,
        [demo],
      );
      return rows[0]?.leaderboard_version ?? -1;
    };
    const was = await version();

    expect(await seed(true)).toEqual(["restored Demo Game Cup with 3 sessions"]);
    expect(await version()).toBe(was + 1);
    const sent = w
      .typed("tournament.leaderboard.changed")
      .filter((e) => e.data.tournament_id === demo);
    expect(sent.at(-1)?.data).toMatchObject({ leaderboard_version: was + 1, top: [] });
  });

  test("a failure after the old runs are collected cancels none of them", async () => {
    await seed();
    const demo = await seeded();
    const before = await sessions(demo);
    w.matches.create = () => Promise.reject(new Error("matches fell over"));
    await expect(seed(true)).rejects.toThrow("matches fell over");
    expect(w.matches.calls.filter((c) => c.call === "cancel")).toEqual([]);
    expect(await sessions(demo)).toEqual(before);
  });

  test("the old runs are cancelled once the cup is in place, a done one left as is", async () => {
    await seed();
    const demo = await seeded();
    const old = await sessions(demo);
    const done = w.matches.runs.get(old[0]?.run_id as string);
    if (done !== undefined) done.state = "done";
    expect(await seed(true)).toEqual(["restored Demo Game Cup with 3 sessions"]);
    const cancelled = w.matches.calls.filter((c) => c.call === "cancel").map((c) => c.run);
    expect(cancelled.sort()).toEqual(
      old
        .slice(1)
        .map((s) => s.run_id)
        .sort(),
    );
  });

  test("a crew change still counts as made by hand once the person's data is erased", async () => {
    await seed();
    const [first] = await sessions(await seeded());
    const moved = await w.call("lead", "PATCH", `/api/tournament/sessions/${String(first?.id)}`, {
      starts_at: at(120).toISOString(),
    });
    expect(moved.statusCode).toBe(200);
    expect((await w.call("lead", "DELETE", "/api/tournament/me")).statusCode).toBe(204);
    w.now = at(DAY);
    expect(await seed()).toEqual([HAND_MADE]);
  });
});
