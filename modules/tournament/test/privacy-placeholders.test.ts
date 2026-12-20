// The privacy delete's placeholders (#1378): one match holds two walk-ins and one person who sat in
// under two in-game names. They delete their data one by one. Each delete changes only the rows
// of the person deleted, and every removed person (and each of the person's names) keeps a key of
// their own, so no two rows of the sheet, its taps, awards or the answers kept for a retry merge.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { DATABASE_URL, TRUNCATE, freshDatabase, json, world } from "./helpers.js";
import type { World } from "./helpers.js";
import { MIGRATIONS_DIR } from "../src/db.js";
import { lockRoster, lockedHeat, player, png, readerOn, sideOf, upload } from "./scoring-world.js";

let pool: pg.Pool;
let w: World;

interface Sheet {
  decisions: {
    rows: Record<string, unknown>;
    placed: string[];
    awards: { key: string }[];
    links?: Record<string, string>;
  };
  published: { rows: { key: string; screen_name: string | null }[]; order: string[]; awards: { key: string }[] }; // prettier-ignore
}

/** Every sheet key (`p:`, `s:`, `e:`) a value holds, as a key or a string, with repeats. */
function keysIn(value: unknown, into: string[] = []): string[] {
  if (typeof value === "string" && /^[pse]:/.test(value)) into.push(value);
  else if (Array.isArray(value)) for (const x of value) keysIn(x, into);
  else if (typeof value === "object" && value !== null)
    for (const [k, v] of Object.entries(value)) {
      if (/^[pse]:/.test(k)) into.push(k);
      keysIn(v, into);
    }
  return into;
}

describe.skipIf(!DATABASE_URL)("the privacy delete's placeholders", () => {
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

  const sheetOf = async (match: string): Promise<Sheet> =>
    (
      await pool.query(`SELECT decisions, published FROM tournament_sheets WHERE match_id = $1`, [
        match,
      ])
    ).rows[0] as Sheet;
  const readOf = async (): Promise<string[]> =>
    (
      (await pool.query(`SELECT read FROM tournament_screens`)).rows[0] as {
        read: { players: { name: string }[] };
      }
    ).read.players.map((p) => p.name);
  const answerOf = async (): Promise<unknown> =>
    (await pool.query<{ body: unknown }>(`SELECT body FROM tournament_idempotency WHERE caller = 'user:u_mika' AND body::text LIKE '%published%'`)) // prettier-ignore
    .rows[0]?.body;

  test("two walk-ins and one person under two in-game names, deleted one by one, never touch or merge another's rows", async () => {
    const { s, base, match } = await lockedHeat(w, ["p1", "p2", "p3"]);
    lockRoster(w, s, ["p1", "p2", "p3"], ["p8", "p9"]);
    const [a, b, c] = ["p1", "p2", "p3"].map((p) => sideOf(w, s, p)) as [string, string, string];
    const tenant = (
      (await pool.query(`SELECT tenant_id FROM tournament_sessions WHERE id = $1`, [s.id]))
        .rows[0] as { tenant_id: string }
    ).tenant_id;
    // p4's game keeps "Ace" for them; another match of the game linked their earlier "OldAce".
    await pool.query(
      `INSERT INTO tournament_game_names (tenant_id, user_id, game_key, name, name_key, linked_at)
       VALUES ($1, 'u_p4', 'g_demo', 'Ace', 'ace', now())`,
      [tenant],
    );
    await pool.query(
      `INSERT INTO tournament_sheets (tenant_id, match_id, session_id, decisions, updated_at)
       VALUES ($1, 'm0', $2, '{"links": {"oldace": "u_p4"}}', now())`,
      [tenant, s.id],
    );
    await readerOn(w);
    // The score screen shows p4 under both names, beside a name nobody is linked to.
    w.reader.screen = {
      players: [player("Ace", 1), player("OldAce", 2), player("Cid", 3)],
      teams: [],
    };
    const shot = json(await upload(w, "mika", `${base}/score-screens`, await png())).screen as {
      id: string;
    };
    expect((await w.call("mika", "POST", `/api/tournament/score-screens/${shot.id}/read`, {})).statusCode).toBe(200); // prettier-ignore
    const put = await w.call("mika", "PUT", `${base}/scoring`, {
      placed: [a, "p:u_p8", "p:u_p9", b, c],
      rows: {
        [`e:${a}`]: { status: "played" },
        [`e:${b}`]: { status: "played" },
        [`e:${c}`]: { status: "played" },
        "p:u_p8": { status: "played" },
        "p:u_p9": { status: "no_show" },
        "s:ace": { status: "played" },
        "s:oldace": { status: "no_show" },
        "s:cid": { status: "skip" },
      },
      awards: [
        { key: "p:u_p9", award_id: null, name: "MVP", points: 1 },
        { key: "s:oldace", award_id: null, name: "Best play", points: 1 },
        { key: "s:cid", award_id: null, name: "Comeback", points: 1 },
      ],
    });
    expect(put.statusCode, put.body).toBe(200);
    const ready = await w.call("mika", "POST", `${base}/scoring/ready`, {});
    expect(ready.statusCode, ready.body).toBe(200);
    const first = await sheetOf(match);
    expect(Object.keys(first.decisions.rows)).toEqual(
      expect.arrayContaining(["p:u_p8", "p:u_p9", "s:ace", "s:oldace", "s:cid"]),
    );

    // Each delete renames the deleted person's keys only: every other key, and each row's value,
    // stays as it was, and no two keys become one.
    const renamed = new Map<string, string>();
    const expectOnly = async (gone: string[]) => {
      const answer = await answerOf();
      const sameKeys = (k: string) => renamed.get(k) ?? k;
      const sheet = await sheetOf(match);
      for (const [k, v] of Object.entries(first.decisions.rows))
        expect(sheet.decisions.rows[sameKeys(k)], k).toEqual(v);
      expect(Object.keys(sheet.decisions.rows)).toHaveLength(Object.keys(first.decisions.rows).length); // prettier-ignore
      expect(new Set(sheet.decisions.placed).size).toBe(first.decisions.placed.length);
      expect(sheet.decisions.placed).toEqual(first.decisions.placed.map(sameKeys));
      expect(sheet.decisions.awards.map((x) => x.key)).toEqual(first.decisions.awards.map((x) => sameKeys(x.key))); // prettier-ignore
      expect(sheet.published.order).toEqual(first.published.order.map(sameKeys));
      expect(sheet.published.rows.map((x) => x.key)).toEqual(first.published.rows.map((x) => sameKeys(x.key))); // prettier-ignore
      expect(new Set(sheet.published.order).size).toBe(sheet.published.order.length);
      for (const k of gone) expect(keysIn(sheet), k).not.toContain(k);
      // The answer kept for the crew's retry names each row as the sheet now does.
      expect([...new Set(keysIn(answer))].filter((k) => !k.startsWith("e:")).sort()).toEqual(
        [...new Set(keysIn(sheet))].filter((k) => !k.startsWith("e:")).sort(),
      );
    };

    expect((await w.call("p8", "DELETE", "/api/tournament/me")).statusCode).toBe(204);
    const p8 = (await sheetOf(match)).decisions.placed[1] as string;
    expect(p8).toMatch(/^p:removed_\d+$/);
    renamed.set("p:u_p8", p8);
    await expectOnly(["p:u_p8"]);

    expect((await w.call("p9", "DELETE", "/api/tournament/me")).statusCode).toBe(204);
    const p9 = (await sheetOf(match)).decisions.placed[2] as string;
    expect(p9).toMatch(/^p:removed_\d+$/);
    expect(p9).not.toBe(p8);
    renamed.set("p:u_p9", p9);
    await expectOnly(["p:u_p9"]);

    expect((await w.call("p4", "DELETE", "/api/tournament/me")).statusCode).toBe(204);
    const names = await readOf();
    expect(names[2]).toBe("Cid");
    const [ace, oldAce] = names.map((n) => `s:${n.toLowerCase()}`) as [string, string];
    expect(names.slice(0, 2).join()).not.toMatch(/ace/i);
    expect(ace).not.toBe(oldAce);
    renamed.set("s:ace", ace);
    renamed.set("s:oldace", oldAce);
    await expectOnly(["s:ace", "s:oldace"]);
    // Three removed people, four placeholders: none is another's.
    expect(new Set([p8, p9, ace, oldAce].map((k) => k.slice(2))).size).toBe(4);
    expect((await sheetOf("m0")).decisions.links).toEqual({});
  });

  test("an event's numbers start past the ones deletes before migration 013 left", async () => {
    const { s, base, match } = await lockedHeat(w, ["p1", "p2"]);
    lockRoster(w, s, ["p1", "p2"], ["p9"]);
    const put = await w.call("mika", "PUT", `${base}/scoring`, {
      placed: ["p:u_p9", sideOf(w, s, "p1"), sideOf(w, s, "p2")],
      rows: { "p:u_p9": { status: "played" } },
    });
    expect(put.statusCode, put.body).toBe(200);
    const tenant = (
      (await pool.query(`SELECT tenant_id FROM tournament_sessions WHERE id = $1`, [s.id]))
        .rows[0] as { tenant_id: string }
    ).tenant_id;
    // Rows an older delete numbered per sheet and per match.
    await pool.query(
      `INSERT INTO tournament_sheets (tenant_id, match_id, session_id, decisions, updated_at)
       VALUES ($1, 'old', $2, '{"rows": {"p:removed_7": {}, "s:removed player 12": {}}}', now())`,
      [tenant, s.id],
    );
    await pool.query(`DELETE FROM tournament_removed`);
    const sql = readFileSync(join(MIGRATIONS_DIR, "013_removed.sql"), "utf8");
    await pool.query(sql.slice(sql.indexOf("DO $$")));

    expect((await w.call("p9", "DELETE", "/api/tournament/me")).statusCode).toBe(204);
    expect((await sheetOf(match)).decisions.placed[0]).toBe("p:removed_13");
  });

  test("a locked sign-up keeps its place under the person's placeholder id, which no event names", async () => {
    const { s } = await lockedHeat(w, ["p1", "p2"]);
    expect((await w.call("p1", "DELETE", "/api/tournament/me")).statusCode).toBe(204);
    const { rows } = await pool.query<{ user_id: string }>(
      `SELECT user_id FROM tournament_registrations WHERE session_id = $1 ORDER BY user_id`,
      [s.id],
    );
    expect(rows.map((r) => r.user_id)).toEqual([expect.stringMatching(/^removed_\d+$/), "u_p2"]);
    const gone = await w.call("mika", "POST", `/api/tournament/sessions/${s.id}/cancel`, {
      reason: "The server is down.",
    });
    expect(gone.statusCode, gone.body).toBe(200);
    expect(w.typed("tournament.session.cancelled")[0]?.data).toMatchObject({ user_ids: ["u_p2"] });
  });

  test("a sheet that names the person's in-game name only in its awards, taps and order loses it", async () => {
    const { s } = await lockedHeat(w, ["p1", "p2"]);
    const tenant = (
      (await pool.query(`SELECT tenant_id FROM tournament_sessions WHERE id = $1`, [s.id]))
        .rows[0] as { tenant_id: string }
    ).tenant_id;
    await pool.query(
      `INSERT INTO tournament_game_names (tenant_id, user_id, game_key, name, name_key, linked_at)
       VALUES ($1, 'u_p4', 'g_demo', 'Ace', 'ace', now())`,
      [tenant],
    );
    await pool.query(
      `INSERT INTO tournament_sheets (tenant_id, match_id, session_id, decisions, published, updated_at)
       VALUES ($1, 'm9', $2, $3, $4, now())`,
      [
        tenant,
        s.id,
        JSON.stringify({ rows: {}, awards: [{ key: "s:ace" }], placed: ["s:ace", "s:cid"] }),
        JSON.stringify({ rows: [], order: ["s:cid", "s:ace"], awards: [{ key: "s:ace" }] }),
      ],
    );
    expect((await w.call("p4", "DELETE", "/api/tournament/me")).statusCode).toBe(204);
    const sheet = await sheetOf("m9");
    expect(keysIn(sheet)).not.toContain("s:ace");
    const ace = sheet.decisions.placed[0] as string;
    expect(ace).toMatch(/^s:removed player \d+$/);
    expect(sheet.decisions.awards.map((x) => x.key)).toEqual([ace]);
    expect(sheet.published.order).toEqual(["s:cid", ace]);
    expect(sheet.published.awards.map((x) => x.key)).toEqual([ace]);
  });
});
