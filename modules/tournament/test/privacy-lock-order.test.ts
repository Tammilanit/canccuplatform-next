// The privacy delete against crew writes that run beside it (#1435): a match's first sheet, saved
// while the delete walks, must not keep the person's name, and a decide that holds its session
// while the delete holds the screens must not deadlock with it.
import pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { DATABASE_URL, TRUNCATE, freshDatabase, json, world } from "./helpers.js";
import type { World } from "./helpers.js";
import { lockedHeat, player, png, readerOn, upload } from "./scoring-world.js";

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

describe.skipIf(!DATABASE_URL)("the privacy delete beside crew writes", () => {
  beforeAll(async () => {
    pool = await freshDatabase();
  });
  afterAll(async () => {
    await pool.end();
  });
  beforeEach(async () => {
    await pool.query(`DROP TRIGGER IF EXISTS tournament_test_hold ON tournament_sheets`);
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
});
