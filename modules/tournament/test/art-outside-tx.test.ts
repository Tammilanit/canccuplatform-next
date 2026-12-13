// An art link is read before the write's transaction (#1145): a slow link (up to 5 s) never holds
// the session rows or the storage count lock, and a clone of several sessions holds them for no
// fetch at all.
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import {
  DATABASE_URL,
  TRUNCATE,
  createSession,
  freshDatabase,
  sessionOf,
  world,
  type World,
} from "./helpers.js";

let pool: pg.Pool;
let w: World;

const QUAKE = { id: null, name: "Old Quake" };
const STEAM = "https://store.steampowered.com/app/2310/Quake/";
const artOf = (s: object) => (s as { game: { art_url: string | null } }).game.art_url;

/** Whether a tenant transaction was open at each art read, in order. */
function watchTransactions(): boolean[] {
  const db = w.deps.db;
  const tenant = db.tenant.bind(db);
  let open = 0;
  db.tenant = async (fn: never) => {
    open += 1;
    try {
      return await tenant(fn);
    } finally {
      open -= 1;
    }
  };
  const fetchArt = w.deps.games.fetchArt.bind(w.deps.games);
  const inTx: boolean[] = [];
  w.deps.games.fetchArt = (link) => {
    inTx.push(open > 0);
    return fetchArt(link);
  };
  return inTx;
}

describe.skipIf(!DATABASE_URL)("art read before the write's transaction", () => {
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

  test("adding a session reads its art with no transaction open", async () => {
    const inTx = watchTransactions();
    const s = await createSession(w, { game: QUAKE });
    expect(artOf(s)).toMatch(/^\/api\/tournament\/art\//);
    expect(inTx).toEqual([false]);
  });

  test("changing a session's art reads the new link with no transaction open", async () => {
    const s = await createSession(w, { game: QUAKE });
    const inTx = watchTransactions();
    const r = await w.call("lead", "PATCH", `/api/tournament/sessions/${s.id}`, {
      game: { ...QUAKE, art: STEAM },
    });
    expect(r.statusCode).toBe(200);
    expect(artOf(sessionOf(r))).not.toBe(artOf(s));
    expect(artOf(sessionOf(r))).toMatch(/^\/api\/tournament\/art\//);
    expect(inTx).toEqual([false]);
  });

  test("a clone reads each session's art with no transaction open", async () => {
    await createSession(w, { game: QUAKE, label: "A" });
    await createSession(w, { game: { ...QUAKE, art: STEAM }, label: "B" });
    w.series = { demo: true };
    const inTx = watchTransactions();
    const r = await w.call(
      "lead",
      "POST",
      "/api/tournament/clone",
      { source_tenant_id: "demo", shift_seconds: 3600 },
      { host: "two.test" },
    );
    expect(r.statusCode).toBe(201);
    expect(inTx).toEqual([false, false]);
  });
});

describe.skipIf(!DATABASE_URL)("a change whose art moved after its read", () => {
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

  // Lead B sends the same game with no art; before B's write opens, lead A's change of art commits.
  // B's game was read from the session as it stood, so it must not put back A's deleted copy.
  test("keeps the art another save stored since the change read the session", async () => {
    const s = await createSession(w, { game: QUAKE });
    const path = `/api/tournament/sessions/${s.id}`;
    const db = w.deps.db;
    const tenant = db.tenant.bind(db);
    let a: Awaited<ReturnType<typeof w.call>> | undefined;
    let reads = 0;
    db.tenant = (async (fn: never) => {
      reads += 1;
      // B's first transaction looks up a stored answer for its key (#1189), the second reads the
      // session and the third is its write.
      if (reads === 3) {
        db.tenant = tenant;
        a = await w.call("lead", "PATCH", path, { game: { ...QUAKE, art: STEAM } });
      }
      return tenant(fn);
    }) as never;
    const b = await w.call("lead", "PATCH", path, { game: QUAKE, label: "B" });
    expect(a?.statusCode).toBe(200);
    expect(b.statusCode).toBe(200);
    const fromA = artOf(sessionOf(a as never));
    expect(fromA).not.toBe(artOf(s));
    expect(artOf(sessionOf(b))).toBe(fromA);
    expect((await w.call(null, "GET", fromA as string)).statusCode).toBe(200);
  });
});
