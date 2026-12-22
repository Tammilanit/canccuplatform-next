// Clone (D14): a new event of the series takes the tournaments and their sessions, shifted, with
// new runs; never sign-ups, results or finalists.
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import {
  DATABASE_URL,
  TRUNCATE,
  at,
  createSession,
  errorCode,
  freshDatabase,
  json,
  signUp,
  world,
  type World,
} from "./helpers.js";

let pool: pg.Pool;
let w: World;

const WEEK = 7 * 24 * 3600;
const clone = (who = "lead", source = "demo") =>
  w.call(
    who,
    "POST",
    "/api/tournament/clone",
    {
      source_tenant_id: source,
      shift_seconds: WEEK,
    },
    { host: "two.test" },
  );

describe.skipIf(!DATABASE_URL)("clone", () => {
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

  test("tournaments and sessions shifted, new runs, no sign-ups or results", async () => {
    const a = await createSession(w, { label: "Opener", places: 12 });
    await signUp(w, a.id, "p1", "p2");
    await w.matches.lock(a.run_id);
    await w.matches.settle(a.run_id);
    const cancelled = await createSession(w, { label: "Gone" });
    await w.call("mika", "POST", `/api/tournament/sessions/${cancelled.id}/cancel`, {});
    await w.call("lead", "POST", "/api/tournament/tournaments", {
      name: "Demo Kids Cup",
      settings: { final_size: 2, reveal_minutes: 7, lobby_hold_minutes: 4, race_minutes: 45 },
    });
    w.series = { demo: true };
    const r = await clone();
    expect(r.statusCode).toBe(201);
    expect(json(r)).toMatchObject({ tournaments: 2, sessions: 1 });
    const two = { host: "two.test" };
    const list = json(await w.call(null, "GET", "/api/tournament/tournaments", undefined, two));
    expect(list.tournaments).toMatchObject([
      { name: "Tournament", is_default: true },
      // The hall's times travel with their tournament (#1222).
      { name: "Demo Kids Cup", is_default: false, settings: { final_size: 2, reveal_minutes: 7, lobby_hold_minutes: 4, race_minutes: 45 } }, // prettier-ignore
    ]);
    const sessions = json(await w.call(null, "GET", "/api/tournament/sessions", undefined, two))
      .sessions as Record<string, unknown>[];
    expect(sessions).toHaveLength(1);
    expect(sessions[0]).toMatchObject({
      name: "Demo Game Opener",
      places: 12,
      starts_at: new Date(at(90).getTime() + WEEK * 1000).toISOString(),
      registered_count: 0,
    });
    expect(sessions[0]?.run_id).not.toBe(a.run_id);
    expect(w.typed("tournament.session.added", "two")).toHaveLength(1);
    expect(errorCode(await clone())).toBe("tournament_not_empty");
  });

  test("only from an event of the same series where the caller is an event admin", async () => {
    await createSession(w);
    w.series = { demo: false };
    expect(errorCode(await clone())).toBe("missing_right");
    w.series = {};
    expect(errorCode(await clone())).toBe("missing_right");
    expect(errorCode(await clone("mika"))).toBe("missing_right");
  });
});
