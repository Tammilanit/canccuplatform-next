// The desk's bot section (contracts/matches.md, The Run `requests`): who the bot found in voice
// but could not move is listed with their team and room, so the crew moves them by hand (#1118).
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { DATABASE_URL, TRUNCATE, at, createSession, freshDatabase, world } from "./helpers.js";
import type { World } from "./helpers.js";
import type { RunRequest } from "../src/types.js";

let pool: pg.Pool;
let w: World;

const desk = (id: string) =>
  w.app.inject({
    method: "GET",
    url: `/crew/sessions/${id}`,
    headers: { host: "demo.test", cookie: "lanstage_session=mika" },
  });

const person = (n: number, team: string, room: string) => ({
  user_id: `u_${String(n)}`,
  discord_user_id: null,
  name: `Player ${String(n)}`,
  team,
  room: { room_key: `team:${team}`, channel_id: "300000000000000001", name: room },
});

describe.skipIf(!DATABASE_URL)("the desk's bot section", () => {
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

  test("who is in voice but was not moved is listed with their team and room", async () => {
    const s = await createSession(w);
    const run = w.matches.runs.get(s.run_id);
    const moves = (
      id: string,
      match: string | null,
      notMoved: NonNullable<RunRequest["not_moved"]>,
    ) => ({
      id,
      kind: "moves",
      match_id: match,
      state: "answered",
      sent_at: at(-5).toISOString(),
      not_moved: notMoved,
    });
    run?.requests.push(
      moves("rq_1", "m_1", [person(2, "Red", "Red room")]),
      moves("rq_2", "m_2", [person(3, "Blue", "Blue room")]),
      // m_2 moved again: only its latest answer counts.
      moves("rq_3", "m_2", []),
    );
    const r = await desk(s.id);
    expect(r.body).toContain("In voice but not moved: move them by hand.");
    expect(r.body).toMatch(/Player 2<\/span>\s*<small class="trn-hint">Red · Red room<\/small>/);
    expect(r.body).not.toContain("Player 3");
  });

  test("nobody left unmoved: no list", async () => {
    const s = await createSession(w);
    const r = await desk(s.id);
    expect(r.body).not.toContain("not moved");
  });
});
