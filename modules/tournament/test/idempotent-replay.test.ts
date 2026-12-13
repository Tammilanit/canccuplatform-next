// A retried write answers its stored reply before any read-ahead (E2, #1189): the game and art
// reads (#1145) depend on state the first request changed, so a retry must not repeat them.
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
  world,
  type World,
} from "./helpers.js";

let pool: pg.Pool;
let w: World;

const QUAKE = { id: null, name: "Old Quake" };
const STEAM = "https://store.steampowered.com/app/2310/Quake/";
const RETRY = { key: "retried-key-0001" };

const newSession = (game: object, o: { key?: string } = {}) =>
  w.call(
    "lead",
    "POST",
    "/api/tournament/sessions",
    {
      game,
      label: "",
      starts_at: at(90).toISOString(),
      registration_closes_at: at(60).toISOString(),
      mode: "one_match",
    },
    o,
  );

const clone = (o: { key?: string } = {}) =>
  w.call(
    "lead",
    "POST",
    "/api/tournament/clone",
    { source_tenant_id: "demo", shift_seconds: 3600 },
    { host: "two.test", ...o },
  );

describe.skipIf(!DATABASE_URL)("a retried write answers its stored reply first", () => {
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

  test("a PATCH retried after the session was removed answers the first 200", async () => {
    const s = await createSession(w, { game: QUAKE });
    const path = `/api/tournament/sessions/${s.id}`;
    const change = { game: { ...QUAKE, art: STEAM } };
    const first = await w.call("lead", "PATCH", path, change, RETRY);
    expect(first.statusCode).toBe(200);
    expect((await w.call("lead", "DELETE", path)).statusCode).toBe(204);
    w.artRead = [];
    const again = await w.call("lead", "PATCH", path, change, RETRY);
    expect(again.statusCode).toBe(200);
    expect(json(again)).toEqual(json(first));
    expect(w.artRead).toEqual([]);
  });

  test("a retried POST answers its stored 201 without reading the art again", async () => {
    const first = await newSession({ ...QUAKE, art: STEAM }, RETRY);
    expect(first.statusCode).toBe(201);
    w.artRead = [];
    const again = await newSession({ ...QUAKE, art: STEAM }, RETRY);
    expect(again.statusCode).toBe(201);
    expect(json(again)).toEqual(json(first));
    expect(w.artRead).toEqual([]);
  });

  test("a POST retried after its game left the catalogue answers its stored 201", async () => {
    const first = await newSession({ id: "g_demo", name: "Demo Game" }, RETRY);
    expect(first.statusCode).toBe(201);
    w.catalogue = [];
    const again = await newSession({ id: "g_demo", name: "Demo Game" }, RETRY);
    expect(again.statusCode).toBe(201);
    expect(json(again)).toEqual(json(first));
  });

  test("a retried clone answers its stored 201 without reading any link", async () => {
    await createSession(w, { game: QUAKE, label: "A" });
    await createSession(w, { game: { ...QUAKE, art: STEAM }, label: "B" });
    w.series = { demo: true };
    const first = await clone(RETRY);
    expect(first.statusCode).toBe(201);
    w.artRead = [];
    const again = await clone(RETRY);
    expect(again.statusCode).toBe(201);
    expect(json(again)).toEqual(json(first));
    expect(w.artRead).toEqual([]);
  });

  test("a clone retried while the first one commits answers the first one's 201", async () => {
    await createSession(w, { game: { ...QUAKE, art: STEAM }, label: "B" });
    w.series = { demo: true };
    let first: Awaited<ReturnType<typeof clone>> | undefined;
    // The retry found no stored answer; the first request commits before its own empty check.
    w.inSeries = async () => {
      w.inSeries = null;
      first = await clone(RETRY);
    };
    const again = await clone(RETRY);
    expect(first?.statusCode).toBe(201);
    expect(again.statusCode).toBe(201);
    expect(json(again)).toEqual(json(first as NonNullable<typeof first>));
  });

  test("a clone into an event with a tournament answers 409 before reading any link", async () => {
    await createSession(w, { game: { ...QUAKE, art: STEAM }, label: "B" });
    await w.call(
      "lead",
      "POST",
      "/api/tournament/tournaments",
      { name: "Cup" },
      {
        host: "two.test",
      },
    );
    w.series = { demo: true };
    w.artRead = [];
    const r = await clone();
    expect(r.statusCode).toBe(409);
    expect(errorCode(r)).toBe("tournament_not_empty");
    expect(w.artRead).toEqual([]);
  });
});
