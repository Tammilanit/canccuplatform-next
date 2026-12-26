// Admin's readiness read (contracts/tournament.md, Readiness, for admin; #1602): each session
// still to play has its game in the catalogue and a time still ahead in the run of show.
import type pg from "pg";
import { ServiceIdentity } from "@lanstage/kit";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import {
  DATABASE_URL,
  SERVICE_KEY,
  TRUNCATE,
  at,
  createSession,
  freshDatabase,
  world,
  type World,
} from "./helpers.js";

let pool: pg.Pool;
let w: World;

const read = (tenant: string, module = "admin") =>
  w.app.inject({
    method: "GET",
    url: `/internal/tournament/readiness?tenant_id=${tenant}`,
    headers: {
      host: "tournament:8080",
      ...new ServiceIdentity({ module, key: SERVICE_KEY }).headers("tournament"),
    },
  });

type Check = { id: string; ready: boolean; text: string; why: string };
const check = async (id: string): Promise<Check> => {
  const res = await read("demo");
  expect(res.statusCode).toBe(200);
  const found = res.json<{ checks: Check[] }>().checks.find((c) => c.id === id);
  if (found === undefined) throw new Error(`no check ${id}`);
  return found;
};

describe.skipIf(!DATABASE_URL)("the tournament's readiness for admin", () => {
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

  test("an event without sessions is ready by both checks", async () => {
    const res = await read("demo");
    expect(res.json()).toEqual({
      checks: [
        {
          id: "tournament.games",
          name: "tournament games",
          severity: "minor",
          ready: true,
          text: "Every session has its game",
          why: "",
          read_right: "tournament.crew.manage",
          fix: { href: "/tournament/crew", label: "Pick the games", right: "tournament.settings.write" }, // prettier-ignore
        },
        {
          id: "tournament.times",
          name: "tournament times",
          severity: "minor",
          ready: true,
          text: "Every session has a time ahead",
          why: "",
          read_right: "tournament.crew.manage",
          fix: { href: "/tournament/crew", label: "Fix the times", right: "tournament.settings.write" }, // prettier-ignore
        },
      ],
    });
  });

  test("a session whose game left the catalogue is not ready, and names it", async () => {
    await createSession(w, { label: "Cup" });
    expect((await check("tournament.games")).ready).toBe(true);
    // Ignored or merged in Games: the active catalogue no longer lists it.
    w.catalogue = (w.catalogue ?? []).filter((g) => g.id !== "g_demo");
    expect(await check("tournament.games")).toMatchObject({
      ready: false,
      text: "Demo Game Cup has a game that is not in Games",
      why: "It was ignored or merged there, so the screens show no cover for it.",
    });
  });

  test("two such sessions are counted and named; a game of the lead's own is fine", async () => {
    await createSession(w, { label: "Cup" });
    await createSession(w, { label: "Final", starts_at: at(200).toISOString() });
    await createSession(w, { game: { id: null, name: "Lan Party Classic" } });
    w.catalogue = [];
    expect(await check("tournament.games")).toMatchObject({
      ready: false,
      text: "Two sessions have a game that is not in Games",
      why: "Demo Game Cup and Demo Game Final.",
    });
  });

  test("a games module that does not answer refuses no session", async () => {
    await createSession(w);
    w.catalogue = null;
    expect((await check("tournament.games")).ready).toBe(true);
  });

  test("a session still to play whose start has passed is not ready", async () => {
    const s = await createSession(w, { label: "Cup" });
    expect((await check("tournament.times")).ready).toBe(true);
    w.now = at(120);
    expect(await check("tournament.times")).toMatchObject({
      ready: false,
      text: "Demo Game Cup starts in the past",
      why: "The run of show never shows it as coming: move it to the event's days.",
    });
    // Played, or cancelled: nothing is left to fix.
    await pool.query(`UPDATE tournament_sessions SET status = 'cancelled' WHERE id = $1`, [s.id]);
    expect((await check("tournament.times")).ready).toBe(true);
  });

  test("answers admin alone, and only for an event it knows", async () => {
    expect((await read("demo", "screen")).statusCode).toBe(403);
    expect((await read("nowhere")).statusCode).toBe(404);
  });
});
