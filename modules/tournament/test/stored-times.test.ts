// contracts/tournament.md, Tournaments: a tournament holding a time outside its range reads that
// time's default. The last call and the lobby's opening go by it in the schedule, the hub's
// closing-soon marks and the crew pages alike (#1539), as every other time does (timingOf).
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import {
  DATABASE_URL,
  TRUNCATE,
  at,
  createSession,
  freshDatabase,
  json,
  sessionOf,
  tick,
  world,
  type World,
} from "./helpers.js";

let pool: pg.Pool;
let w: World;

const stored = (times: Record<string, number>) =>
  pool.query(`UPDATE tournament_tournaments SET settings = settings || $1::jsonb`, [
    JSON.stringify(times),
  ]);

const page = async (who: string, url: string) =>
  (
    await w.app.inject({
      method: "GET",
      url,
      headers: { host: "demo.test", cookie: `lanstage_session=${who}` },
    })
  ).body;

describe.skipIf(!DATABASE_URL)("a stored time outside its range", () => {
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

  test("the schedule calls last and opens the lobby at the defaults", async () => {
    const s = await createSession(w);
    await stored({ last_call_minutes: 999, lobby_minutes: 500 });
    const lobbies = () => w.matches.calls.filter((c) => c.call === "lobby");
    await tick(w);
    await tick(w);
    const now = sessionOf(await w.call(null, "GET", `/api/tournament/sessions/${s.id}`));
    expect(now.status).toBe("registration_open");
    expect(w.typed("tournament.registration.last_call")).toHaveLength(0);
    expect(lobbies()).toHaveLength(0);
    w.now = at(30);
    await tick(w);
    expect(w.typed("tournament.registration.last_call")).toHaveLength(1);
    w.now = at(74);
    await tick(w);
    await tick(w);
    expect(lobbies()).toHaveLength(0);
    w.now = at(75);
    await tick(w);
    expect(lobbies()).toHaveLength(1);
  });

  test("the hub marks sign-up closing soon only within the default last call", async () => {
    await createSession(w);
    await stored({ last_call_minutes: 999 });
    const soon = async () => {
      const summary = json(await w.call("p9", "GET", "/api/tournament/me/summary"));
      const mine = json(await w.call("p9", "GET", "/api/tournament/me/sessions"));
      const days = mine.days as { sessions: { closing_soon: boolean }[] }[];
      return [summary.closing_soon_count, days[0]?.sessions[0]?.closing_soon];
    };
    expect(await soon()).toEqual([0, false]);
    w.now = at(30);
    expect(await soon()).toEqual([1, true]);
  });

  test("the crew pages say the lobby opens when the schedule opens it", async () => {
    const s = await createSession(w);
    await pool.query(`UPDATE tournament_sessions SET status = 'registration_closed'`);
    const times = async () => [
      /By the schedule at ([^<]+)</.exec(await page("mika", `/crew/sessions/${s.id}`))?.[1],
      /the lobby opens ([^<]+)</.exec(await page("mika", "/crew"))?.[1],
    ];
    const defaults = await times();
    expect(defaults.every((t) => t !== undefined)).toBe(true);
    await stored({ lobby_minutes: 500 });
    expect(await times()).toEqual(defaults);
    for (const url of [`/crew/sessions/${s.id}/edit`, "/crew/new"])
      expect(await page("lead", url)).toContain("The lobby opens 15 min before the start");
  });
});
