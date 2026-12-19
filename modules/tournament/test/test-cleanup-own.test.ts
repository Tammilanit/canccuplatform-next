// The tournament's own part of the test-run cleanup (#1034): finished sessions go too, as the
// module's own remove does; files go with their storage released once; the Demo Game Cup stays.
import { mkdir, writeFile } from "node:fs/promises";
import { withTenant } from "@lanstage/kit";
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import {
  deleteRunRows,
  ownResidue,
  removeRunFiles,
  removeRunSessions,
} from "../src/test-cleanup/own.js";
import { footageDir, footagePath } from "../src/footage-files.js";
import { writePhoto } from "../src/photos.js";
import { type TestScope, gatherScope } from "../src/test-cleanup/scope.js";
import { DATABASE_URL, TRUNCATE, freshDatabase, world, type World } from "./helpers.js";
import { DEMO_CUP, TEST_CUP, seedTestCup, type Seeded } from "./test-cleanup-world.js";

let pool: pg.Pool;
let w: World;
let seeded: Seeded;
let scope: TestScope;

const inDemo = <T>(fn: () => Promise<T>) => withTenant("demo", fn);
const count = async (sql: string, values: unknown[] = []) =>
  Number(((await pool.query(sql, values)).rows[0] as { n: string }).n);

async function addFile(kind: "photos" | "screens", owner: string, file: string, bytes: number) {
  await inDemo(() => writePhoto(w.deps, file, Buffer.alloc(bytes, 1), kind));
  w.reserved += bytes;
  const sql =
    kind === "photos"
      ? `INSERT INTO tournament_photos (tenant_id, id, tournament_id, slot, file, type, bytes, created_at)
         VALUES ('demo', $1, $2, 'winner', $3, 'image/png', $4, now())`
      : `INSERT INTO tournament_screens (tenant_id, id, session_id, match_id, file, bytes, content_type,
           source, uploaded_by_name, state, created_at)
         VALUES ('demo', $1, $2, 'tm_x', $3, $4, 'image/png', 'crew', 'Crew', 'saved', now())`;
  await pool.query(sql, [`id_${file}`, owner, file, bytes]);
}

describe.skipIf(!DATABASE_URL)("the tournament's own cleanup", () => {
  beforeAll(async () => {
    pool = await freshDatabase();
  });
  afterAll(async () => {
    await pool.end();
  });
  beforeEach(async () => {
    await pool.query(TRUNCATE);
    w = await world(pool);
    seeded = await seedTestCup(w);
    scope = await inDemo(() =>
      w.deps.db.tenant((c) => gatherScope(c, w.store, "demo", TEST_CUP, null)),
    );
  });

  test("every session goes, the finished one too; only open runs are cancelled", async () => {
    expect(await inDemo(() => removeRunSessions(w.deps, "demo", scope))).toBe(5);
    expect(await count(`SELECT count(*) n FROM tournament_sessions WHERE tournament_id = $1`, [TEST_CUP])).toBe(0); // prettier-ignore
    const cancelled = w.matches.calls.filter((c) => c.call === "cancel").map((c) => c.run);
    const [open, closed, running] = seeded.runs;
    expect(cancelled.sort()).toEqual([open, closed, running].sort());
    const removed = w.typed("tournament.session.removed").map((e) => e.data);
    expect(removed.map((d) => d.session_id).sort()).toEqual(Object.values(seeded.sessions).sort());
    expect(removed.every((d) => d.actor_user_id === null)).toBe(true);
    expect(await inDemo(() => removeRunSessions(w.deps, "demo", scope))).toBe(0);
  });

  test("a settled run that matches refuses to cancel does not stop the session's removal", async () => {
    const run = w.matches.runs.get(seeded.runs[2] ?? "");
    if (run !== undefined) run.state = "done";
    await pool.query(`UPDATE tournament_sessions SET status = 'running' WHERE id = $1`, [
      seeded.sessions.running,
    ]);
    expect(await inDemo(() => removeRunSessions(w.deps, "demo", scope))).toBe(5);
  });

  test("files go with their storage released once; the Demo Game Cup's stay", async () => {
    await addFile("photos", TEST_CUP, "p1.png", 100);
    await addFile("screens", seeded.sessions.finished, "s1.png", 50);
    await addFile("photos", DEMO_CUP, "p2.png", 7);
    expect(await inDemo(() => removeRunFiles(w.deps, scope))).toBe(2);
    expect(w.reserved).toBe(7);
    expect(await inDemo(() => w.files.open("photos/p1.png"))).toBeNull();
    expect(await inDemo(() => w.files.open("screens/s1.png"))).toBeNull();
    expect(await inDemo(() => w.files.open("photos/p2.png"))).not.toBeNull();
    expect(await inDemo(() => removeRunFiles(w.deps, scope))).toBe(0);
    expect(w.reserved).toBe(7);
  });

  test("footage of the Test Cup goes with both files and its storage; the Demo Game Cup's stays", async () => {
    const add = async (id: string, session: string | null, user: string, file: string) => {
      await inDemo(async () => {
        await mkdir(footageDir(w.deps.filesDir), { recursive: true });
        await writeFile(footagePath(w.deps.filesDir, file), Buffer.alloc(10, 1));
        await writeFile(footagePath(w.deps.filesDir, `o-${file}`), Buffer.alloc(5, 1));
      });
      w.reserved += 15;
      await pool.query(
        `INSERT INTO tournament_footage (tenant_id, id, session_id, kind, source, state, file, bytes,
           original_file, original_bytes, user_id, name, created_at)
         VALUES ('demo', $1, $2, 'clip', 'hub', 'pending', $3, 10, $4, 5, $5, 'X', now())`,
        [id, session, file, `o-${file}`, user],
      );
    };
    await add("f1", seeded.sessions.finished, "u_po", "f1.mp4");
    await add("f2", null, "sim-t1-1", "f2.mp4");
    await add("f3", null, "u_demo", "f3.mp4");
    expect(await inDemo(() => ownResidue(w.deps, scope))).toHaveProperty("tournament_footage", 2);
    expect(await inDemo(() => removeRunFiles(w.deps, scope))).toBe(2);
    expect(w.reserved).toBe(15);
    expect(await count(`SELECT count(*) n FROM tournament_footage`)).toBe(1);
    expect(await inDemo(() => w.files.open("footage/o-f1.mp4"))).toBeNull();
    expect(await inDemo(() => w.files.open("footage/f3.mp4"))).not.toBeNull();
  });

  test("the rest of the Test Cup goes, the sim people's names too; the Demo Game Cup stays", async () => {
    for (const [user, game] of [
      ["sim-t1-1", "g"],
      ["u_po", "g"],
      ["u_demo", "g"],
    ]) {
      await pool.query(
        `INSERT INTO tournament_game_names (tenant_id, user_id, game_key, name, name_key, linked_at)
         VALUES ('demo', $1, $2, $1, $1, now())`,
        [user, game],
      );
    }
    await pool.query(
      `INSERT INTO tournament_history (tenant_id, tournament_id, action, actor_name, at)
       VALUES ('demo', $1, 'tournament.created', 'X', now()), ('demo', $2, 'tournament.created', 'X', now())`,
      [TEST_CUP, DEMO_CUP],
    );
    await pool.query(
      `INSERT INTO tournament_idempotency (tenant_id, caller, key, at) VALUES
       ('demo', 'user:sim-t1-1', 'k1', now()), ('demo', 'user:u_po', 'k2', now())`,
    );
    await inDemo(() => removeRunSessions(w.deps, "demo", scope));
    const removed = await inDemo(() => deleteRunRows(w.deps, scope));
    expect(removed.tournament_tournaments).toBe(1);
    expect(removed.tournament_history).toBeGreaterThan(1);
    expect(await count(`SELECT count(*) n FROM tournament_tournaments`)).toBe(1);
    expect(await count(`SELECT count(*) n FROM tournament_history WHERE tournament_id = $1`, [TEST_CUP])).toBe(0); // prettier-ignore
    expect(await count(`SELECT count(*) n FROM tournament_history WHERE tournament_id = $1`, [DEMO_CUP])).toBeGreaterThan(1); // prettier-ignore
    expect(await count(`SELECT count(*) n FROM tournament_sessions`)).toBe(1);
    const names = await pool.query(`SELECT user_id FROM tournament_game_names ORDER BY user_id`);
    expect(names.rows.map((r: { user_id: string }) => r.user_id)).toEqual(["u_demo", "u_po"]);
    const keys = await pool.query(
      `SELECT DISTINCT caller FROM tournament_idempotency WHERE caller IN ($$user:u_po$$, $$user:sim-t1-1$$)`,
    );
    expect(keys.rows).toEqual([{ caller: "user:u_po" }]);
    expect(await inDemo(() => ownResidue(w.deps, scope))).toEqual({});
    const again = await inDemo(() => deleteRunRows(w.deps, scope));
    expect(Object.values(again).every((n) => n === 0)).toBe(true);
  });

  test("the residue names what is left", async () => {
    expect(await inDemo(() => ownResidue(w.deps, scope))).toMatchObject({
      tournament_tournaments: 1,
      tournament_sessions: 5,
    });
  });
});
