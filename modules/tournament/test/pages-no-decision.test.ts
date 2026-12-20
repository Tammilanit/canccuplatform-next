// A page form post without a decision (#1255): the API refuses a decision it is not given, so the
// crew pages pass on what the form sent instead of taking it as accept or save, and show the
// API's refusal; nothing is decided.
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import {
  DATABASE_URL,
  TRUNCATE,
  at,
  createSession,
  freshDatabase,
  json,
  world,
  type World,
} from "./helpers.js";
import { lockedHeat, png, upload } from "./scoring-world.js";

let pool: pg.Pool;
let w: World;

const post = (who: string, url: string, fields: Record<string, string>) =>
  w.app.inject({
    method: "POST",
    url,
    headers: {
      host: "demo.test",
      "content-type": "application/x-www-form-urlencoded",
      cookie: `lanstage_session=${who}`,
    },
    payload: new URLSearchParams({
      idempotency_key: `form-${String(Math.random()).slice(2, 12)}`,
      ...fields,
    }).toString(),
  });

describe.skipIf(!DATABASE_URL)("a crew form without a decision", () => {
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

  test("a join request is neither accepted nor declined", async () => {
    const closed = await createSession(w, {
      starts_at: at(30).toISOString(),
      registration_closes_at: at(-1).toISOString(),
    });
    const path = `/api/tournament/sessions/${closed.id}`;
    await w.call("p1", "PUT", `${path}/interest/me`, {});
    const asked = await w.call("p1", "POST", `${path}/join-requests`, {});
    expect(asked.statusCode).toBe(201);
    const id = (json(asked).join_request as { id: string }).id;
    const r = await post("lead", `/crew/sessions/${closed.id}/join/${id}`, {});
    expect(r.statusCode).toBe(303);
    expect(String(r.headers.location)).toContain("error=");
    const { rows } = await pool.query(`SELECT state FROM tournament_join_requests`);
    expect(rows).toEqual([{ state: "pending" }]);
  });

  test("a player's score screen stays a draft", async () => {
    const heat = await lockedHeat(w, ["p1", "p2"]);
    const up = await upload(w, "p1", `${heat.base}/score-screens`, await png());
    const id = (json(up).screen as { id: string }).id;
    const url = `/crew/sessions/${heat.s.id}/score/${heat.match}`;
    const r = await post("mika", url, { op: "decide", screen: id });
    expect(r.statusCode).toBe(303);
    expect(String(r.headers.location)).toContain("error=");
    const { rows } = await pool.query(`SELECT state FROM tournament_screens`);
    expect(rows).toEqual([{ state: "draft" }]);
    expect(w.matches.screenshots.map((x) => x.state)).toEqual(["draft"]);
  });
});
