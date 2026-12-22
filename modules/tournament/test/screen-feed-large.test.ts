// The screens' read at a large event (#1493, O2 and E12; contracts/tournament.md, The screens'
// read): Screen reads it at every build of every zone, so it must stay quick with many sessions,
// sign-ups and points rows. The numbers this measured are in the PR of #1493; the bound here is
// generous, a guard against a read that turns quadratic, not a benchmark.
import type pg from "pg";
import { ServiceIdentity } from "@lanstage/kit";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import {
  DATABASE_URL,
  SERVICE_KEY,
  TRUNCATE,
  T0,
  at,
  createSession,
  freshDatabase,
  world,
  type World,
} from "./helpers.js";

let pool: pg.Pool;
let w: World;

const SCREEN = new ServiceIdentity({ module: "screen", key: SERVICE_KEY });
/** A large LAN: 24 sessions the evening holds, 64 players in each, 16 of them over with points. */
const SESSIONS = 24;
const PLAYERS = 64;
const FINISHED = 16;

async function read(): Promise<number> {
  const started = performance.now();
  const r = await w.app.inject({
    method: "GET",
    url: "/internal/tournament/screen?tenant_id=demo",
    headers: { host: "tournament:8080", ...SCREEN.headers("tournament") },
  });
  expect(r.statusCode).toBe(200);
  return performance.now() - started;
}

/** One session's sign-ups and, once it is over, its points rows, as the module writes them. */
async function fill(session: string, finished: boolean, hoursAgo: number) {
  const players = Array.from({ length: PLAYERS }, (_, i) => i);
  await pool.query(
    `INSERT INTO tournament_registrations (tenant_id, session_id, user_id, name, state, added_by, registered_at)
     SELECT 'demo', $1, 'u_' || i, 'Player ' || i, 'registered', 'self', $2 FROM unnest($3::int[]) AS i`,
    [session, T0, players],
  );
  if (!finished) return;
  const ended = new Date(T0.getTime() - hoursAgo * 3600_000);
  await pool.query(
    `UPDATE tournament_sessions SET status = 'finished', starts_at = $2, ends_at = $2,
       registration_closes_at = $2 WHERE tenant_id = 'demo' AND id = $1`,
    [session, ended],
  );
  await pool.query(
    `INSERT INTO tournament_points (tenant_id, session_id, position, user_id, name, rank, side_name, points_placing, points)
     SELECT 'demo', $1, i + 1, 'u_' || ((i * 7 + $2) % 200), 'Player ' || ((i * 7 + $2) % 200), i + 1, 'Player ' || i, i + 1, greatest(0, 25 - i)
     FROM unnest($3::int[]) AS i`,
    [session, Math.round(hoursAgo * 2), players],
  );
}

describe.skipIf(!DATABASE_URL)("the venue screen's read at a large event", () => {
  beforeAll(async () => {
    pool = await freshDatabase();
    await pool.query(TRUNCATE);
    w = await world(pool);
    for (let n = 0; n < SESSIONS; n++) {
      const s = await createSession(w, {
        label: `Heat ${String(n + 1)}`,
        starts_at: at(90 + n * 30).toISOString(),
      });
      await fill(s.id, n < FINISHED, (FINISHED - n) * 0.5);
    }
  }, 120_000);
  afterAll(async () => {
    await pool.end();
  });

  test("answers each read well within the sources' timeout", async () => {
    await read(); // the first read warms the module's own caches, as on a stack
    const times: number[] = [];
    for (let i = 0; i < 30; i++) times.push(await read());
    times.sort((a, b) => a - b);
    const p95 = times[Math.floor(times.length * 0.95)] as number;
    // Screen's sources give up after 1.5 s (compose/sources.ts): far under it, even on a busy runner.
    expect(p95).toBeLessThan(750);
  }, 120_000);
});
