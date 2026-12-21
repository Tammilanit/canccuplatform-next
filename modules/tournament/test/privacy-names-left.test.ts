// In-game names the privacy delete used to leave behind (#1416): a name a legacy row of someone
// else's spells with capitals, a screenshot name matched to the person by their display name, names
// only a kept answer ties to them, and a crew save that commits while the delete walks the sheets.
import pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { DATABASE_URL, TRUNCATE, freshDatabase, json, world } from "./helpers.js";
import type { World } from "./helpers.js";
import { lockedHeat, player, png, readerOn, upload } from "./scoring-world.js";

let pool: pg.Pool;
let w: World;

/** A locked heat of p1 and p2 whose read score screen shows `names`. */
async function heatRead(names: string[]) {
  const heat = await lockedHeat(w, ["p1", "p2"]);
  await readerOn(w);
  w.reader.screen = { players: names.map((n, i) => player(n, i + 1)), teams: [] };
  const shot = json(await upload(w, "mika", `${heat.base}/score-screens`, await png())).screen as {
    id: string;
  };
  const read = await w.call("mika", "POST", `/api/tournament/score-screens/${shot.id}/read`, {});
  expect(read.statusCode, read.body).toBe(200);
  const tenant = (
    (await pool.query(`SELECT tenant_id FROM tournament_sessions WHERE id = $1`, [heat.s.id]))
      .rows[0] as { tenant_id: string }
  ).tenant_id;
  return { ...heat, tenant };
}

const readNames = async (): Promise<string[]> =>
  (
    (await pool.query(`SELECT read FROM tournament_screens`)).rows[0] as {
      read: { players: { name: string }[] };
    }
  ).read.players.map((p) => p.name);

const forget = async (who: string) => {
  expect((await w.call(who, "DELETE", "/api/tournament/me")).statusCode).toBe(204);
};

describe.skipIf(!DATABASE_URL)("names the privacy delete takes out", () => {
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

  test("another person's legacy row spelt with capitals never keeps the person's name", async () => {
    const { tenant, s } = await heatRead(["ann", "Bo"]);
    // Migration 012 kept a legacy row's key as its name stood: "Ann" is no reader's key. Another
    // match of the game linked "ann" to p1, so the game's names are read.
    await pool.query(
      `INSERT INTO tournament_game_names (tenant_id, user_id, game_key, name, name_key, linked_at)
       VALUES ($1, 'u_p4', 'g_demo', 'Ann', 'Ann', now()), ($1, 'u_p1', 'g_demo', 'ann', 'ann', now())`,
      [tenant],
    );
    await pool.query(
      `INSERT INTO tournament_sheets (tenant_id, match_id, session_id, decisions, updated_at)
       VALUES ($1, 'm0', $2, '{"links": {"ann": "u_p1"}}', now())`,
      [tenant, s.id],
    );
    await forget("p1");
    expect((await readNames()).map((n) => n.toLowerCase())).not.toContain("ann");
  });

  test("a screenshot name the sheet matched by the person's display name leaves the read", async () => {
    await heatRead(["Player 1", "Bo"]);
    await forget("p1");
    const names = await readNames();
    expect(names).not.toContain("Player 1");
    expect(names).toContain("Bo");
  });

  test("a display name someone else is linked to stays theirs", async () => {
    const { tenant, s, match } = await heatRead(["Player 1", "Bo"]);
    await pool.query(
      `INSERT INTO tournament_sheets (tenant_id, match_id, session_id, decisions, updated_at)
       VALUES ($1, $2, $3, '{"links": {"player 1": "u_p2"}}', now())`,
      [tenant, match, s.id],
    );
    await forget("p1");
    expect(await readNames()).toContain("Player 1");
  });

  test("names only a kept answer ties to the person get placeholders of their own", async () => {
    const { tenant, s, match } = await heatRead(["Bo"]);
    const row = (key: string, name: string) => ({
      key,
      person: { user_id: "u_p1", name: "Player 1" },
      screen_name: name,
    });
    const body = {
      session: { id: s.id },
      match: { id: match },
      rows: [row("s:zed", "Zed"), row("s:yan", "Yan")],
      decisions: { rows: { "s:zed": { status: "played" }, "s:yan": { status: "no_show" } } },
    };
    await pool.query(
      `INSERT INTO tournament_idempotency (tenant_id, caller, key, at, status, body)
       VALUES ($1, 'user:u_mika', 'kept-answer-1416', now(), 200, $2)`,
      [tenant, JSON.stringify(body)],
    );
    await forget("p1");
    const kept = (
      await pool.query(`SELECT body FROM tournament_idempotency WHERE key = 'kept-answer-1416'`)
    ).rows[0] as { body: { decisions: { rows: Record<string, unknown> } } };
    const keys = Object.keys(kept.body.decisions.rows);
    expect(keys).toHaveLength(2);
    for (const k of keys) expect(k).toMatch(/^s:removed player \d+$/);
    expect(JSON.stringify(kept.body).toLowerCase()).not.toMatch(/zed|yan|u_p1/);
  });

  test("a crew save that commits while the delete holds the sheets never puts the person back", async () => {
    const { tenant, s, match, base } = await heatRead(["Bo"]);
    // p9 is in no session: only the sheets walker reaches this link to them.
    await pool.query(
      `INSERT INTO tournament_sheets (tenant_id, match_id, session_id, decisions, updated_at)
       VALUES ($1, $2, $3, '{"links": {"zed": "u_p9"}}', now())`,
      [tenant, match, s.id],
    );
    // The delete's sheet write waits on a lock the test holds, so the crew's save comes in between.
    await pool.query(`CREATE OR REPLACE FUNCTION tournament_test_hold() RETURNS trigger AS $$
      BEGIN PERFORM pg_advisory_xact_lock(1416); RETURN NEW; END $$ LANGUAGE plpgsql`);
    await pool.query(`CREATE TRIGGER tournament_test_hold AFTER UPDATE ON tournament_sheets
      FOR EACH ROW EXECUTE FUNCTION tournament_test_hold()`);
    const holder = new pg.Client({ connectionString: DATABASE_URL });
    await holder.connect();
    try {
      await holder.query(`BEGIN`);
      await holder.query(`SELECT pg_advisory_xact_lock(1416)`);
      const waiting = async (n: number) => {
        await expect
          .poll(
            async () =>
              (
                await pool.query<{ n: number }>(
                  `SELECT count(*)::int AS n FROM pg_stat_activity WHERE wait_event_type = 'Lock' AND datname = current_database()`,
                )
              ).rows[0]?.n,
            { timeout: 5000 },
          )
          .toBeGreaterThanOrEqual(n);
      };
      const deleting = w.call("p9", "DELETE", "/api/tournament/me");
      await waiting(1);
      const saving = w.call("mika", "PUT", `${base}/scoring`, { placed: [] });
      await waiting(2);
      await holder.query(`COMMIT`);
      expect((await deleting).statusCode).toBe(204);
      expect((await saving).statusCode).toBe(200);
    } finally {
      await holder.end();
    }
    const sheet = (
      await pool.query(`SELECT decisions FROM tournament_sheets WHERE match_id = $1`, [match])
    ).rows[0] as { decisions: unknown };
    expect(JSON.stringify(sheet.decisions)).not.toContain("u_p9");
  });
});
