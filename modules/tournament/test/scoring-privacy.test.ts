// Scoring and privacy (contracts/tournament.md, Data and privacy): a player's score screens,
// in-game names and stats are in their export; deleting them removes the person, not the result.
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { DATABASE_URL, TRUNCATE, freshDatabase, json, world } from "./helpers.js";
import type { World } from "./helpers.js";
import { lockRoster, lockedHeat, player, png, readerOn, sideOf, upload } from "./scoring-world.js";

let pool: pg.Pool;
let w: World;

describe.skipIf(!DATABASE_URL)("scoring's personal data", () => {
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

  test("privacy: the export holds a player's screens, names and stats; delete removes the person", async () => {
    const { s, base } = await lockedHeat(w, ["p1", "p2"]);
    lockRoster(w, s, ["p1", "p2"], ["p9"]);
    await readerOn(w);
    w.reader.screen = {
      players: [player("NOVA_x", 1, { kills: 7 }), player("Player 2", 2)],
      teams: [],
    };
    const sent = json(await upload(w, "p1", `${base}/score-screens`, await png())).screen as {
      id: string;
    };
    await w.call("mika", "POST", `/api/tournament/score-screens/${sent.id}/decide`, {
      decision: "saved",
    });
    await w.call("mika", "POST", `/api/tournament/score-screens/${sent.id}/read`, {});
    await w.call("mika", "PUT", `${base}/scoring`, {
      links: { nova_x: "u_p1" },
      games: [[sideOf(w, s, "p1"), sideOf(w, s, "p2")]],
      rows: { "p:u_p9": { status: "played" } },
      awards: [{ key: `e:${sideOf(w, s, "p1")}`, award_id: null, name: "MVP", points: 1 }],
    });
    expect((await w.call("mika", "POST", `${base}/scoring/ready`, {})).statusCode).toBe(200);
    const mine = json(await w.call("p1", "GET", "/api/tournament/me/export"));
    expect(mine.score_screens).toEqual([
      expect.objectContaining({ id: sent.id, source: "player" }),
    ]);
    expect(mine.game_names).toEqual([expect.objectContaining({ name: "NOVA_x" })]);
    expect(mine.results).toEqual([
      expect.objectContaining({ game_stats: { kills: 7 }, no_show: false }),
    ]);

    expect((await w.call("p1", "DELETE", "/api/tournament/me")).statusCode).toBe(204);
    expect((await w.call("p9", "DELETE", "/api/tournament/me")).statusCode).toBe(204);
    const left = await pool.query<{ t: string }>(
      `SELECT concat_ws('|', (SELECT string_agg(decisions::text || published::text, '|') FROM tournament_sheets),
         (SELECT string_agg(results::text || coalesce(actor_user_id, ''), '|') FROM tournament_result_versions),
         (SELECT string_agg(coalesce(uploaded_by_user_id, '') || uploaded_by_name, '|') FROM tournament_screens),
         (SELECT string_agg(user_id, '|') FROM tournament_game_names)) AS t`,
    );
    expect(left.rows[0]?.t).not.toMatch(/u_p1\b|u_p9|Player 1|Player 9/);
    // The points, stats and counts stay with the result, as "Removed player".
    const after = json(await w.call(null, "GET", `/api/tournament/sessions/${s.id}`)).results as {
      name: string;
      points: number;
    }[];
    expect(
      after
        .filter((r) => r.name === "Removed player")
        .map((r) => r.points)
        .sort(),
    ).toEqual([1, 4]);
  });

  test("privacy: a walk-in tapped into a placements match leaves no user id in the sheet", async () => {
    const { s, base } = await lockedHeat(w, ["p1", "p2", "p3"]);
    lockRoster(w, s, ["p1", "p2", "p3"], ["p9"]);
    const [a, b, c] = ["p1", "p2", "p3"].map((p) => sideOf(w, s, p)) as [string, string, string];
    const put = await w.call("mika", "PUT", `${base}/scoring`, {
      placed: [a, "p:u_p9", b, c],
      rows: { "p:u_p9": { status: "played" } },
      awards: [{ key: "p:u_p9", award_id: null, name: "MVP", points: 1 }],
    });
    expect(json(put).match).toMatchObject({ kind: "placements" });
    expect((await w.call("mika", "POST", `${base}/scoring/ready`, {})).statusCode).toBe(200);
    const before = await pool.query<{ t: string }>(
      `SELECT decisions::text || published::text AS t FROM tournament_sheets`,
    );
    expect(before.rows[0]?.t).toContain("p:u_p9");

    expect((await w.call("p9", "DELETE", "/api/tournament/me")).statusCode).toBe(204);
    const left = await pool.query<{ placed: string[]; order: string[]; t: string }>(
      `SELECT decisions->'placed' AS placed, published->'order' AS order,
         decisions::text || published::text AS t FROM tournament_sheets`,
    );
    expect(left.rows[0]?.t).not.toMatch(/u_p9|Player 9/);
    // The tapped place stays, held by the removed one.
    expect(left.rows[0]?.placed).toEqual([a, "p:removed_1", b, c]);
    expect(left.rows[0]?.order).toEqual([a, "p:removed_1", b, c]);
  });

  test("privacy: two removed walk-ins of one sheet keep a row each", async () => {
    const { s, base } = await lockedHeat(w, ["p1", "p2", "p3"]);
    lockRoster(w, s, ["p1", "p2", "p3"], ["p8", "p9"]);
    const [a, b, c] = ["p1", "p2", "p3"].map((p) => sideOf(w, s, p)) as [string, string, string];
    await w.call("mika", "PUT", `${base}/scoring`, {
      placed: [a, "p:u_p8", "p:u_p9", b, c],
      rows: { "p:u_p8": { status: "played" }, "p:u_p9": { status: "played" } },
      awards: [{ key: "p:u_p9", award_id: null, name: "MVP", points: 1 }],
    });
    const ready = await w.call("mika", "POST", `${base}/scoring/ready`, {});
    expect(ready.statusCode, ready.body).toBe(200);

    expect((await w.call("p8", "DELETE", "/api/tournament/me")).statusCode).toBe(204);
    expect((await w.call("p9", "DELETE", "/api/tournament/me")).statusCode).toBe(204);
    const left = await pool.query<{
      placed: string[];
      rows: Record<string, unknown>;
      awards: { key: string }[];
      order: string[];
    }>(
      `SELECT decisions->'placed' AS placed, decisions->'rows' AS rows,
         decisions->'awards' AS awards, published->'order' AS order FROM tournament_sheets`,
    );
    const sheet = left.rows[0];
    expect(sheet?.placed).toEqual([a, "p:removed_1", "p:removed_2", b, c]);
    expect(sheet?.order).toEqual([a, "p:removed_1", "p:removed_2", b, c]);
    expect(Object.keys(sheet?.rows ?? {}).sort()).toEqual(["p:removed_1", "p:removed_2"]);
    expect(sheet?.awards.map((x) => x.key)).toEqual(["p:removed_2"]);
  });

  test("privacy: two removed people's unlinked rows of one match stay apart, each with its decision", async () => {
    const { s } = await lockedHeat(w, ["p1", "p2", "p3"]);
    const { rows } = await pool.query(`SELECT tenant_id FROM tournament_sessions WHERE id = $1`, [s.id]); // prettier-ignore
    const tenant = (rows[0] as { tenant_id: string }).tenant_id;
    for (const [user, name] of [
      ["u_p1", "Ace"],
      ["u_p2", "Bolt"],
    ])
      await pool.query(
        `INSERT INTO tournament_game_names (tenant_id, user_id, game_key, name, name_key, linked_at)
         VALUES ($1, $2, 'g_demo', $3, $4, now())`,
        [tenant, user, name, String(name).toLowerCase()],
      );
    const read = { players: [player("Ace", 1), player("Bolt", 2), player("Cid", 3)], teams: [] };
    await pool.query(
      `INSERT INTO tournament_screens (tenant_id, id, session_id, match_id, file, bytes, content_type, source, uploaded_by_name, state, read, created_at)
       VALUES ($1, 'sc_1', $2, 'm1', 'f.png', 1, 'image/png', 'crew', 'Lead', 'saved', $3, now())`,
      [tenant, s.id, JSON.stringify(read)],
    );
    // Rows the crew decided on by the screen's names, nobody linked to them.
    const decisions = {
      rows: { "s:ace": { status: "played" }, "s:bolt": { status: "no_show" } },
      awards: [{ key: "s:bolt", award_id: null, name: "MVP", points: 1 }],
      placed: ["s:ace", "s:bolt"],
    };
    await pool.query(
      `INSERT INTO tournament_sheets (tenant_id, match_id, session_id, decisions, updated_at)
       VALUES ($1, 'm1', $2, $3, now())`,
      [tenant, s.id, JSON.stringify(decisions)],
    );

    expect((await w.call("p1", "DELETE", "/api/tournament/me")).statusCode).toBe(204);
    expect((await w.call("p2", "DELETE", "/api/tournament/me")).statusCode).toBe(204);
    const sheet = (
      await pool.query(`SELECT decisions FROM tournament_sheets WHERE match_id = 'm1'`)
    ).rows[0] as { decisions: typeof decisions };
    const names = (
      (await pool.query(`SELECT read FROM tournament_screens WHERE id = 'sc_1'`)).rows[0] as {
        read: typeof read;
      }
    ).read.players.map((p) => p.name);
    expect(names[2]).toBe("Cid");
    const [first, second] = names.map((n) => `s:${n.toLowerCase()}`) as [string, string];
    expect(first).not.toBe(second);
    expect(names.slice(0, 2).join()).not.toMatch(/ace|bolt/i);
    // Each row the sheet builds from the read still meets its own decision.
    expect(sheet.decisions.rows).toEqual({
      [first]: { status: "played" },
      [second]: { status: "no_show" },
    });
    expect(sheet.decisions.awards.map((a) => a.key)).toEqual([second]);
    expect(sheet.decisions.placed).toEqual([first, second]);
  });

  /** A heat whose match m1 has one score screen read as `names`, and its sheet; the tenant. */
  async function readMatch(names: string[], sheet: Record<string, unknown>) {
    const { s } = await lockedHeat(w, ["p1", "p2", "p3"]);
    const { rows } = await pool.query(`SELECT tenant_id FROM tournament_sessions WHERE id = $1`, [s.id]); // prettier-ignore
    const tenant = (rows[0] as { tenant_id: string }).tenant_id;
    const read = { players: names.map((n, i) => player(n, i + 1)), teams: [] };
    await pool.query(
      `INSERT INTO tournament_screens (tenant_id, id, session_id, match_id, file, bytes, content_type, source, uploaded_by_name, state, read, created_at)
       VALUES ($1, 'sc_1', $2, 'm1', 'f.png', 1, 'image/png', 'crew', 'Lead', 'saved', $3, now())`,
      [tenant, s.id, JSON.stringify(read)],
    );
    await pool.query(
      `INSERT INTO tournament_sheets (tenant_id, match_id, session_id, decisions, published, updated_at)
       VALUES ($1, 'm1', $2, $3, $4, now())`,
      [tenant, s.id, JSON.stringify(sheet.decisions ?? {}), JSON.stringify(sheet.published ?? null)], // prettier-ignore
    );
    return { s, tenant };
  }
  const readNames = async () =>
    (
      (await pool.query(`SELECT read FROM tournament_screens WHERE id = 'sc_1'`)).rows[0] as {
        read: { players: { name: string }[] };
      }
    ).read.players.map((p) => p.name);

  // An earlier removed person whose screen was deleted lives on only in the published sheet.
  test("privacy: a removed name kept only by the published sheet is not given again", async () => {
    const earlier = "s:removed player";
    const { tenant } = await readMatch(["Bolt", "Cid"], {
      decisions: { rows: { "s:bolt": { status: "played" } } },
      published: {
        rows: [{ key: earlier, screen_name: "Removed player" }, { key: "s:bolt", screen_name: "Bolt" }], // prettier-ignore
        order: [earlier, "s:bolt"],
        awards: [{ key: earlier, name: "MVP" }],
      },
    });
    await pool.query(
      `INSERT INTO tournament_game_names (tenant_id, user_id, game_key, name, name_key, linked_at)
       VALUES ($1, 'u_p2', 'g_demo', 'Bolt', 'bolt', now())`,
      [tenant],
    );

    expect((await w.call("p2", "DELETE", "/api/tournament/me")).statusCode).toBe(204);
    const [bolt] = await readNames();
    expect(bolt).toMatch(/^Removed player \d+$/);
    const { rows } = await pool.query(`SELECT published FROM tournament_sheets WHERE match_id = 'm1'`); // prettier-ignore
    const p = (rows[0] as { published: { order: string[] } }).published;
    expect(p.order).toEqual([earlier, `s:${String(bolt).toLowerCase()}`]);
  });

  // An earlier name of theirs (a link in another match of the game) and today's, in one match.
  test("privacy: one person's two names in one match stay two rows, each with its decision", async () => {
    const { s, tenant } = await readMatch(["Ace", "OldAce", "Cid"], {
      decisions: { rows: { "s:ace": { status: "played" }, "s:oldace": { status: "no_show" } } },
    });
    await pool.query(
      `INSERT INTO tournament_game_names (tenant_id, user_id, game_key, name, name_key, linked_at)
       VALUES ($1, 'u_p1', 'g_demo', 'Ace', 'ace', now())`,
      [tenant],
    );
    await pool.query(
      `INSERT INTO tournament_sheets (tenant_id, match_id, session_id, decisions, updated_at)
       VALUES ($1, 'm0', $2, '{"links": {"oldace": "u_p1"}}', now())`,
      [tenant, s.id],
    );

    expect((await w.call("p1", "DELETE", "/api/tournament/me")).statusCode).toBe(204);
    const names = await readNames();
    expect(names[2]).toBe("Cid");
    expect(names.slice(0, 2).join()).not.toMatch(/ace/i);
    const [first, second] = names.map((n) => `s:${n.toLowerCase()}`) as [string, string];
    expect(first).not.toBe(second);
    const { rows } = await pool.query(`SELECT decisions FROM tournament_sheets WHERE match_id = 'm1'`); // prettier-ignore
    expect((rows[0] as { decisions: { rows: unknown } }).decisions.rows).toEqual({
      [first]: { status: "played" },
      [second]: { status: "no_show" },
    });
  });

  test("privacy: the reader key's setter and a sheet's last writer are forgotten", async () => {
    const { base } = await lockedHeat(w, ["p1", "p2"]);
    await readerOn(w);
    await w.call("mika", "PUT", `${base}/scoring`, { rows: {} });
    const setBy = async () =>
      (json(await w.call("lead", "GET", "/api/tournament/reader")).key as { set_by: unknown })
        .set_by;
    expect(await setBy()).toMatchObject({ user_id: "u_admin" });

    expect((await w.call("admin", "DELETE", "/api/tournament/me")).statusCode).toBe(204);
    expect((await w.call("mika", "DELETE", "/api/tournament/me")).statusCode).toBe(204);
    expect(await setBy()).toBeNull();
    const left = await pool.query<{ t: string | null }>(
      `SELECT concat_ws('|', (SELECT string_agg(coalesce(updated_by_user_id, ''), '|') FROM tournament_sheets),
         (SELECT coalesce(set_by_user_id, '') || coalesce(set_by_name, '') FROM tournament_reader)) AS t`,
    );
    expect(left.rows[0]?.t).not.toMatch(/u_admin|u_mika/);
  });
});
