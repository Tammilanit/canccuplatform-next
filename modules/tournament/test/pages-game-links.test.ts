// The session's game links and notes (#1267, Q5): My sessions and the crew's session page show the
// catalogue entry's store link, wiki link and the crew's notes, to members only, read through the
// games API with the person's own session; the tournament keeps no fields of its own for them.
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import {
  DATABASE_URL,
  TRUNCATE,
  createSession,
  freshDatabase,
  world,
  type World,
} from "./helpers.js";

let pool: pg.Pool;
let w: World;

const page = (who: string | null, url: string) =>
  w.app.inject({
    method: "GET",
    url,
    headers: { host: "demo.test", ...(who === null ? {} : { cookie: `lanstage_session=${who}` }) },
  });

describe.skipIf(!DATABASE_URL)("the session's game links and notes", () => {
  beforeAll(async () => {
    pool = await freshDatabase();
  });
  afterAll(async () => {
    await pool.end();
  });
  beforeEach(async () => {
    await pool.query(TRUNCATE);
    w = await world(pool);
    w.gameLinks.set("g_demo", {
      store: { store: "steam", url: "https://store.steampowered.com/app/1000001" },
      wiki: { url: "https://wiki.example.org/wiki/Demo_Game", source: "pattern", lan: false },
      note: "**Server:** demo.example.org\n- Bring a headset",
    });
  });

  test("a member's My sessions shows the store, the wiki and the crew's notes", async () => {
    await createSession(w, { label: "Opener" });
    const r = await page("p1", "/");
    expect(r.statusCode).toBe(200);
    expect(r.body).toContain('href="https://store.steampowered.com/app/1000001"');
    expect(r.body).toContain('href="https://wiki.example.org/wiki/Demo_Game"');
    expect(r.body).toContain("<strong>Server:</strong> demo.example.org");
    expect(r.body).toContain("<li>Bring a headset</li>");
    expect(w.linksAsked).toEqual([{ id: "g_demo", cookie: "lanstage_session=p1" }]);
  });

  test("a guest and a non-member get none of them", async () => {
    await createSession(w, { label: "Opener" });
    for (const who of [null, "stranger"]) {
      const r = await page(who, "/");
      expect(r.body).not.toContain("wiki.example.org");
      expect(r.body).not.toContain("demo.example.org");
      expect(r.body).not.toContain("store.steampowered.com");
    }
    expect(w.linksAsked).toEqual([]);
  });

  test("the crew's session page shows them too", async () => {
    const s = await createSession(w, { label: "Opener" });
    const r = await page("lead", `/crew/sessions/${s.id}`);
    expect(r.statusCode).toBe(200);
    expect(r.body).toContain('href="https://store.steampowered.com/app/1000001"');
    expect(r.body).toContain('href="https://wiki.example.org/wiki/Demo_Game"');
    expect(r.body).toContain("<strong>Server:</strong> demo.example.org");
  });

  test("a game the catalogue lacks, or a games module that is silent, shows no row", async () => {
    await createSession(w, { game: { id: null, name: "Typed Game" }, label: "Typed" });
    w.gameLinks.clear();
    await createSession(w, { label: "Opener" });
    const r = await page("p1", "/");
    expect(r.statusCode).toBe(200);
    expect(r.body).not.toContain("Notes from the crew");
    expect(r.body).not.toContain("store.steampowered.com");
  });
});
