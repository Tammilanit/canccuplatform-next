// The privacy delete against crew writes that run beside it (#1435): a match's first sheet, saved
// while the delete walks, must not keep the person's name, and a decide that holds its session
// while the delete holds the screens must not deadlock with it. Confirming the finalists and a
// new points table lock their sessions before their other rows, as the delete does (#1453).
import { fileURLToPath } from "node:url";
import { withTenant } from "@lanstage/kit";
import type { SqlClient } from "@lanstage/kit";
import pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import {
  DATABASE_URL,
  TRUNCATE,
  at,
  createSession,
  freshDatabase,
  json,
  signUp,
  world,
} from "./helpers.js";
import type { World } from "./helpers.js";
import { demoCup, seedDemoCup } from "../src/dev-seed.js";
import type { FastifyRequest } from "fastify";
import { idFor } from "../src/http.js";
import { pauseRun, resumeRun } from "../src/test-run/store.js";
import { lockedHeat, player, png, readerOn, upload } from "./scoring-world.js";
import { driverOf, fakeDevSignIn, newRun, startRun, tickAt } from "./test-run-world.js";

let pool: pg.Pool;
let w: World;

/** A locked heat with a read score screen showing `names`, sent by p1 so it is a draft. */
async function heatRead(names: string[]) {
  const heat = await lockedHeat(w, ["p1", "p2"]);
  await readerOn(w);
  w.reader.screen = { players: names.map((n, i) => player(n, i + 1)), teams: [] };
  const up = await upload(w, "p1", `${heat.base}/score-screens`, await png());
  const shot = json(up).screen as { id: string };
  const read = await w.call("mika", "POST", `/api/tournament/score-screens/${shot.id}/read`, {});
  expect(read.statusCode, read.body).toBe(200);
  const tenant = (
    (await pool.query(`SELECT tenant_id FROM tournament_sessions WHERE id = $1`, [heat.s.id]))
      .rows[0] as { tenant_id: string }
  ).tenant_id;
  // p9 is in no session: only their in-game name ties them to this match.
  await pool.query(
    `INSERT INTO tournament_game_names (tenant_id, user_id, game_key, name, name_key, linked_at)
     VALUES ($1, 'u_p9', 'g_demo', 'Zed', 'zed', now())`,
    [tenant],
  );
  return { ...heat, tenant, shot: shot.id };
}

const lockWaits = async (): Promise<number> =>
  (
    await pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM pg_stat_activity WHERE wait_event_type = 'Lock' AND datname = current_database()`,
    )
  ).rows[0]?.n ?? 0;

/** Until `ok` holds; the calls in flight are awaited by the test afterwards either way. */
async function until(ok: () => boolean | Promise<boolean>): Promise<void> {
  const end = Date.now() + 5000;
  while (!(await ok())) {
    if (Date.now() > end) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 20));
  }
}

/** A finished session of p1 and p2, p1 first: their points are in the standings. */
async function played() {
  const s = await createSession(w);
  await signUp(w, s.id, "p1", "p2");
  await w.matches.lock(s.run_id);
  await w.matches.settle(s.run_id);
  return s;
}

/** Session ids as Postgres orders them, as the delete locks them: its collation, not JS's. */
const byId = async (ids?: string[]) =>
  (
    await pool.query<{ id: string }>(
      `SELECT id FROM tournament_sessions WHERE $1::text[] IS NULL OR id = ANY($1) ORDER BY id`,
      [ids ?? null],
    )
  ).rows.map((r) => r.id);

/** The tournament of the test run's cup: its sessions are the only ones yet. */
const cupOf = async () =>
  (await pool.query<{ t: string }>(`SELECT tournament_id AS t FROM tournament_sessions LIMIT 1`))
    .rows[0]?.t ?? "";

/**
 * Runs `write` until a row it writes fires the trigger `AFTER <on> FOR EACH ROW <when>`, which
 * waits on a lock the test holds; then p1's delete starts, and both go on once the delete waits
 * too. On main the write held rows there and wanted a session the delete had locked: a deadlock.
 */
async function interleaved<T>(on: string, write: () => Promise<T>, when = "") {
  await pool.query(`CREATE OR REPLACE FUNCTION tournament_test_hold() RETURNS trigger AS $$
    BEGIN PERFORM pg_advisory_xact_lock(1453); RETURN NEW; END $$ LANGUAGE plpgsql`);
  await pool.query(`CREATE TRIGGER tournament_test_hold AFTER ${on}
    FOR EACH ROW ${when} EXECUTE FUNCTION tournament_test_hold()`);
  const holder = new pg.Client({ connectionString: DATABASE_URL });
  await holder.connect();
  try {
    await holder.query(`BEGIN`);
    await holder.query(`SELECT pg_advisory_xact_lock(1453)`);
    const writing = write();
    await until(async () => (await lockWaits()) >= 1);
    const deleting = w.call("p1", "DELETE", "/api/tournament/me");
    await until(async () => (await lockWaits()) >= 2);
    await holder.query(`COMMIT`);
    return await Promise.all([writing, deleting]);
  } finally {
    await holder.end();
  }
}

describe.skipIf(!DATABASE_URL)("the privacy delete beside crew writes", () => {
  beforeAll(async () => {
    pool = await freshDatabase();
  });
  afterAll(async () => {
    await pool.end();
  });
  beforeEach(async () => {
    for (const t of ["sheets", "finalists", "points", "registrations", "history"])
      await pool.query(`DROP TRIGGER IF EXISTS tournament_test_hold ON tournament_${t}`);
    await pool.query(TRUNCATE);
    w = await world(pool);
  });

  test("a first sheet saved while the delete runs never keeps the person's name", async () => {
    const { base, match } = await heatRead(["Zed", "Bo"]);
    // The save's new sheet waits, uncommitted, on a lock the test holds: the delete runs meanwhile.
    await pool.query(`CREATE OR REPLACE FUNCTION tournament_test_hold() RETURNS trigger AS $$
      BEGIN PERFORM pg_advisory_xact_lock(1435); RETURN NEW; END $$ LANGUAGE plpgsql`);
    await pool.query(`CREATE TRIGGER tournament_test_hold AFTER INSERT ON tournament_sheets
      FOR EACH ROW EXECUTE FUNCTION tournament_test_hold()`);
    const holder = new pg.Client({ connectionString: DATABASE_URL });
    await holder.connect();
    try {
      await holder.query(`BEGIN`);
      await holder.query(`SELECT pg_advisory_xact_lock(1435)`);
      const saving = w.call("mika", "PUT", `${base}/scoring`, {
        rows: { "s:zed": { status: "played" } },
      });
      await until(async () => (await lockWaits()) >= 1);
      let deleted = false;
      const deleting = w.call("p9", "DELETE", "/api/tournament/me").finally(() => {
        deleted = true;
      });
      // A delete that does not wait for the save finishes here, before the sheet commits.
      await until(async () => deleted || (await lockWaits()) >= 2);
      await holder.query(`COMMIT`);
      expect((await saving).statusCode).toBe(200);
      expect((await deleting).statusCode).toBe(204);
    } finally {
      await holder.end();
    }
    const sheet = (
      await pool.query(`SELECT decisions FROM tournament_sheets WHERE match_id = $1`, [match])
    ).rows[0] as { decisions: unknown };
    expect(JSON.stringify(sheet.decisions).toLowerCase()).not.toContain("zed");
  });

  test("a decide that holds its session while the delete runs does not deadlock", async () => {
    const { base, shot } = await heatRead(["Zed", "Bo"]);
    // A sheet, so the delete has a sheet session to lock.
    expect((await w.call("mika", "PUT", `${base}/scoring`, { placed: [] })).statusCode).toBe(200);
    // The decide calls matches with its session locked and updates its screen after: it is held
    // in that call while the delete starts.
    let release = () => {};
    const gate = new Promise<void>((r) => (release = r));
    let entered = false;
    const asCrew = w.matches.asCrew.bind(w.matches);
    w.matches.asCrew = async (...a: Parameters<typeof asCrew>) => {
      if (a[2].endsWith("/decide")) {
        entered = true;
        await gate;
      }
      return asCrew(...a);
    };
    const deciding = w.call("mika", "POST", `/api/tournament/score-screens/${shot}/decide`, {
      decision: "saved",
    });
    await until(() => entered);
    const deleting = w.call("p9", "DELETE", "/api/tournament/me");
    await until(async () => (await lockWaits()) >= 1);
    release();
    const [decided, deleted] = await Promise.all([deciding, deleting]);
    expect(decided.statusCode, decided.body).toBe(200);
    expect(deleted.statusCode, deleted.body).toBe(204);
    const read = (
      await pool.query(`SELECT state, read FROM tournament_screens WHERE id = $1`, [shot])
    ).rows[0] as { state: string; read: unknown };
    expect(read.state).toBe("saved");
    expect(JSON.stringify(read.read).toLowerCase()).not.toContain("zed");
  });

  test("confirming the finalists while a finalist deletes their data does not deadlock", async () => {
    const s = await played();
    const base = `/api/tournament/tournaments/${s.tournament_id}`;
    const final = await createSession(w, {
      is_final: true,
      starts_at: at(300).toISOString(),
      registration_closes_at: at(290).toISOString(),
    });
    const confirm = () => w.call("lead", "PUT", `${base}/finalists`, { user_ids: ["u_p1", "u_p2"] }); // prettier-ignore
    expect((await confirm()).statusCode).toBe(200);
    // Held after its first finalist row, the finalists of before deleted: the delete then starts.
    const [confirmed, deleted] = await interleaved("INSERT ON tournament_finalists", confirm);
    expect(confirmed.statusCode, confirmed.body).toBe(200);
    expect(deleted.statusCode, deleted.body).toBe(204);
    const left = await pool.query(
      `SELECT (SELECT count(*)::int FROM tournament_finalists WHERE user_id = 'u_p1') AS finalists,
              (SELECT count(*)::int FROM tournament_registrations WHERE session_id = $1 AND user_id = 'u_p1') AS seated`,
      [final.id],
    );
    expect(left.rows[0]).toEqual({ finalists: 0, seated: 0 });
  });

  test("a new points table while a player deletes their data does not deadlock", async () => {
    const s = await played();
    // Held after the first points row it recalculates, p1's: the delete then starts.
    const [changed, deleted] = await interleaved("UPDATE OF points ON tournament_points", () =>
      w.call("lead", "PATCH", `/api/tournament/tournaments/${s.tournament_id}`, {
        settings: { points: { ranks: [10, 6], rest: 2 } },
        reason: "Bigger stakes.",
      }),
    );
    expect(changed.statusCode, changed.body).toBe(200);
    expect(deleted.statusCode, deleted.body).toBe(204);
    const rows = await pool.query(
      `SELECT user_id, points FROM tournament_points WHERE session_id = $1 ORDER BY position`,
      [s.id],
    );
    expect(rows.rows).toEqual([
      { user_id: null, points: 10 },
      { user_id: "u_p2", points: 6 },
    ]);
  });

  test("a new final seating the finalists in the other finals while a finalist deletes their data does not deadlock", async () => {
    const s = await played();
    const final = (label: string) => ({
      label,
      is_final: true,
      starts_at: at(300).toISOString(),
      registration_closes_at: at(290).toISOString(),
    });
    const ids = [(await createSession(w, final("A"))).id, (await createSession(w, final("B"))).id];
    const [low, high] = (await byId(ids)) as [string, string];
    const base = `/api/tournament/tournaments/${s.tournament_id}`;
    expect((await w.call("lead", "PUT", `${base}/finalists`, { user_ids: ["u_p1", "u_p2"] })).statusCode).toBe(200); // prettier-ignore
    // The higher id starts first and the lower id's row moves behind it in the table: unordered,
    // the new final's write reaches the higher first (by start or by row), and is held there while
    // the delete has locked the lower.
    await pool.query(`UPDATE tournament_sessions SET starts_at = starts_at - interval '1 minute' WHERE id = $1`, [high]); // prettier-ignore
    await pool.query(`UPDATE tournament_sessions SET revision = revision WHERE id = $1`, [low]);
    const [added, deleted] = await interleaved(
      "INSERT ON tournament_registrations",
      () =>
        w.call("lead", "POST", "/api/tournament/sessions", {
          game: { id: "g_demo", name: "Demo Game" },
          mode: "one_match",
          ...final("C"),
        }),
      `WHEN (NEW.session_id = '${high}')`,
    );
    expect(added.statusCode, added.body).toBe(201);
    expect(deleted.statusCode, deleted.body).toBe(204);
    const seated = await pool.query(
      `SELECT count(*)::int AS n FROM tournament_registrations WHERE user_id = 'u_p1'`,
    );
    expect(seated.rows[0]).toEqual({ n: 0 });
  });

  test("delaying the following sessions while a player deletes their data does not deadlock", async () => {
    const ids = [(await createSession(w, { label: "A" })).id, (await createSession(w, { label: "B" })).id]; // prettier-ignore
    const [low, high] = (await byId(ids)) as [string, string];
    // The higher id starts first: the delay holds it, then wants the lower, which follows it.
    await pool.query(`UPDATE tournament_sessions SET starts_at = starts_at + interval '1 hour' WHERE id = $1`, [low]); // prettier-ignore
    const [delayed, deleted] = await interleaved(
      "INSERT ON tournament_history",
      () => w.call("lead", "POST", `/api/tournament/sessions/${high}/delay`, { minutes: 10, scope: "following" }), // prettier-ignore
      `WHEN (NEW.session_id = '${high}')`,
    );
    expect(delayed.statusCode, delayed.body).toBe(200);
    expect(deleted.statusCode, deleted.body).toBe(204);
    const moved = await pool.query(
      `SELECT count(*)::int AS n FROM tournament_history WHERE action = 'session.delayed'`,
    );
    expect(moved.rows[0]).toEqual({ n: 2 });
  });

  test("the demo seed taking the cup's sessions while a player deletes their data does not deadlock", async () => {
    const cup = await demoCup(fileURLToPath(new URL("../../../events/demo", import.meta.url)));
    const seed = () => withTenant("demo", () => seedDemoCup(w.deps, "demo", cup, "UTC", true));
    await seed();
    const [low, mid, high] = (await byId()) as [string, string, string];
    // Unordered, the seed reads them highest first, by row and by start: it holds the highest and
    // waits for the middle one the test holds, while the delete has the lowest.
    for (const [id, minutes] of [[high, -100], [mid, -90], [low, -80]] as const)
      await pool.query(`UPDATE tournament_sessions SET starts_at = $2 WHERE id = $1`, [id, at(minutes)]); // prettier-ignore
    const holder = new pg.Client({ connectionString: DATABASE_URL });
    await holder.connect();
    try {
      await holder.query(`BEGIN`);
      await holder.query(`SELECT id FROM tournament_sessions WHERE id = $1 FOR UPDATE`, [mid]);
      const seeding = seed();
      await until(async () => (await lockWaits()) >= 1);
      const deleting = w.call("p1", "DELETE", "/api/tournament/me");
      await until(async () => (await lockWaits()) >= 2);
      await holder.query(`COMMIT`);
      const [said, deleted] = await Promise.all([seeding, deleting]);
      expect(said).toHaveLength(1);
      expect(deleted.statusCode, deleted.body).toBe(204);
    } finally {
      await holder.end();
    }
  });

  test("a test run's pause holding its sessions while a player deletes their data does not deadlock", async () => {
    const d = driverOf(w, fakeDevSignIn());
    await startRun(w, newRun());
    for (const m of [0, 2, 5, 6]) await tickAt(w, d, m);
    const [low, high] = (await byId()) as [string, string];
    // The higher id starts first: the hold moves it, then wants the lower, which follows it.
    await pool.query(`UPDATE tournament_sessions SET starts_at = starts_at + interval '1 hour' WHERE id = $1`, [low]); // prettier-ignore
    const before = await pool.query(`SELECT starts_at FROM tournament_sessions ORDER BY id`);
    await withTenant("demo", () => w.deps.db.tenant((c) => pauseRun(c, at(6))));
    const [, deleted] = await interleaved(
      "INSERT ON tournament_history",
      () => tickAt(w, d, 7),
      `WHEN (NEW.session_id = '${high}')`,
    );
    expect(deleted.statusCode, deleted.body).toBe(204);
    const after = await pool.query(`SELECT starts_at FROM tournament_sessions ORDER BY id`);
    const week = 7 * 24 * 60 * 60_000;
    expect(after.rows.map((r: { starts_at: Date }) => r.starts_at.getTime())).toEqual(
      before.rows.map((r: { starts_at: Date }) => r.starts_at.getTime() + week),
    );
  });

  test("a paused tick putting back an earlier pause, then holding, while a player deletes their data does not deadlock (#1471)", async () => {
    const d = driverOf(w, fakeDevSignIn());
    await startRun(w, newRun());
    for (const m of [0, 2, 5, 6]) await tickAt(w, d, m);
    const run = (step: (c: SqlClient) => Promise<unknown>) =>
      withTenant("demo", () => w.deps.db.tenant(step));
    // A pause no tick saw: the next paused tick puts it back first, then holds.
    await run((c) => pauseRun(c, at(6)));
    w.now = at(7);
    await run((c) => resumeRun(c, at(7)));
    // The PO adds a session meanwhile, its id below the cup's: the put-back leaves it, the hold
    // moves it. Its id comes from its idempotency key (idFor).
    const [low, cup] = [(await byId())[0] ?? "", await cupOf()];
    const idOf = (k: string) =>
      idFor({ headers: { "idempotency-key": k } } as unknown as FastifyRequest, "ts", "session");
    let n = 0;
    while (!(await pool.query<{ ok: boolean }>(`SELECT $1::text < $2::text AS ok`, [idOf(`po-${String(n).padStart(8, "0")}`), low])).rows[0]?.ok) n += 1; // prettier-ignore
    const po = idOf(`po-${String(n).padStart(8, "0")}`);
    const added = await w.call("lead", "POST", "/api/tournament/sessions", {
      game: { id: "g_demo", name: "Demo Game" },
      tournament_id: cup,
      starts_at: at(90).toISOString(),
      registration_closes_at: at(60).toISOString(),
      mode: "one_match",
    }, { key: `po-${String(n).padStart(8, "0")}` }); // prettier-ignore
    expect(added.statusCode, added.body).toBe(201);
    expect((await byId())[0]).toBe(po);
    await run((c) => pauseRun(c, at(8)));
    // Held at the put-back's first move, the cup's own sessions locked: the delete then starts.
    const [ticked, deleted] = await interleaved(
      "INSERT ON tournament_history",
      () => tickAt(w, d, 9),
      `WHEN (NEW.action = 'session.delayed' AND NEW.session_id <> '${po}')`,
    );
    expect(deleted.statusCode, deleted.body).toBe(204);
    expect(ticked.memo.held).toHaveLength(3);
  });
});
