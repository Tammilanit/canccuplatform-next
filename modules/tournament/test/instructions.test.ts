// The session's instructions link (D23 A, #1065; contracts/tournament.md, Sessions): set on the
// set-up form, https only, kept by a clone, shown as "How to play" to the player and the crew.
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import {
  DATABASE_URL,
  TRUNCATE,
  createSession,
  errorCode,
  freshDatabase,
  json,
  sessionOf,
  signUp,
  world,
  type World,
} from "./helpers.js";

let pool: pg.Pool;
let w: World;

const LINK = "https://demo.example/how-to-join-demo-game";
const HOW_TO_PLAY = `<a href="${LINK}" target="_blank" rel="noopener noreferrer"`;

const page = (who: string, url: string) =>
  w.app.inject({
    method: "GET",
    url,
    headers: { host: "demo.test", cookie: `lanstage_session=${who}` },
  });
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
const FORM = {
  game_name: "Demo Game",
  label: "Open",
  starts_at: "2026-10-29T21:30",
  mode: "one_match",
  team_size: "1",
  template: "",
  match_minutes: "20",
};
const read = async (id: string) =>
  sessionOf(await w.call(null, "GET", `/api/tournament/sessions/${id}`));

describe.skipIf(!DATABASE_URL)("the instructions link", () => {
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

  test("the API stores the normalised https:// form of a link", async () => {
    const s = await createSession(w);
    for (const raw of ["Https://demo.example/rules", "https:demo.example/rules"]) {
      const r = await w.call("lead", "PATCH", `/api/tournament/sessions/${s.id}`, {
        instructions_url: raw,
      });
      expect(r.statusCode).toBe(200);
      expect(sessionOf(r).instructions_url).toBe("https://demo.example/rules");
    }
  });

  test("the API keeps an https link, clears it with null, and refuses anything else", async () => {
    const s = await createSession(w, { instructions_url: LINK });
    expect(s.instructions_url).toBe(LINK);
    expect((await createSession(w)).instructions_url).toBeNull();
    for (const bad of [
      "http://demo.example/rules",
      "javascript:alert(1)",
      "https://",
      "not a link",
      `https://demo.example/${"a".repeat(480)}`,
      42,
    ]) {
      const r = await w.call("lead", "PATCH", `/api/tournament/sessions/${s.id}`, {
        instructions_url: bad,
      });
      expect(r.statusCode).toBe(400);
      expect(errorCode(r)).toBe("invalid_request");
    }
    const made = await w.call("lead", "POST", "/api/tournament/sessions", {
      game: { id: "g_demo", name: "Demo Game" },
      label: "",
      starts_at: new Date(w.now.getTime() + 90 * 60_000).toISOString(),
      instructions_url: "javascript:alert(1)",
    });
    expect(errorCode(made)).toBe("invalid_request");
    const kept = await w.call("lead", "PATCH", `/api/tournament/sessions/${s.id}`, { label: "x" });
    expect(sessionOf(kept).instructions_url).toBe(LINK);
    const cleared = await w.call("lead", "PATCH", `/api/tournament/sessions/${s.id}`, {
      instructions_url: null,
    });
    expect(sessionOf(cleared).instructions_url).toBeNull();
    expect(w.typed("tournament.session.changed").at(-1)?.data).toMatchObject({
      changed: ["instructions_url"],
    });
  });

  test("the set-up form saves and clears it, and no longer offers the show preset", async () => {
    const blank = await page("lead", "/crew/new");
    expect(blank.body).toContain("Instructions page (optional)");
    expect(blank.body).toContain("Rules, how to join the game");
    expect(blank.body).not.toContain('name="show_preset"');
    const made = await post("lead", "/crew/new", { ...FORM, instructions_url: LINK });
    expect(made.statusCode).toBe(303);
    const id = /sessions\/(ts_[^?]+)/.exec(String(made.headers.location))?.[1] ?? "";
    expect((await read(id)).instructions_url).toBe(LINK);
    // The preset is kept as the API set it: the form that no longer shows it leaves it alone.
    await w.call("lead", "PATCH", `/api/tournament/sessions/${id}`, { show_preset: "arena" });
    const edit = await page("lead", `/crew/sessions/${id}/edit`);
    expect(edit.body).toContain(`value="${LINK}"`);
    const refused = await post("lead", `/crew/sessions/${id}/edit`, {
      ...FORM,
      instructions_url: "http://demo.example/rules",
    });
    // Refused by the API: back to the form with its words.
    expect(String(refused.headers.location)).toMatch(/\/edit\?error=.*https%20link/);
    expect((await read(id)).instructions_url).toBe(LINK);
    const saved = await post("lead", `/crew/sessions/${id}/edit`, {
      ...FORM,
      instructions_url: "",
    });
    expect(saved.statusCode).toBe(303);
    expect(await read(id)).toMatchObject({ instructions_url: null, show_preset: "arena" });
  });

  test("My sessions, the crew's session page and the match card show How to play", async () => {
    const s = await createSession(w, { label: "Open", instructions_url: LINK });
    const plain = await createSession(w, { label: "Plain" });
    await signUp(w, s.id, "p1", "p2");
    await signUp(w, plain.id, "p1", "p2");
    const mine = (await page("p1", "/")).body;
    expect(mine).toContain(HOW_TO_PLAY);
    expect(mine).toMatch(/lanstage-i--info" aria-hidden="true"><\/span>How to play<\/a/);
    expect(mine.split(HOW_TO_PLAY)).toHaveLength(2);
    const crew = (await page("mika", `/crew/sessions/${s.id}`)).body;
    expect(crew).toContain(HOW_TO_PLAY);
    expect((await page("mika", `/crew/sessions/${plain.id}`)).body).not.toContain("How to play");
    await w.matches.lock(s.run_id);
    await w.matches.lock(plain.run_id);
    const cards = json(await w.call("p1", "GET", "/api/tournament/me/matches")).matches;
    expect(cards).toMatchObject([
      { session: { id: s.id, instructions_url: LINK } },
      { session: { id: plain.id, instructions_url: null } },
    ]);
  });

  test("a clone keeps the link", async () => {
    await createSession(w, { instructions_url: LINK });
    w.series = { demo: true };
    const r = await w.call(
      "lead",
      "POST",
      "/api/tournament/clone",
      { source_tenant_id: "demo", shift_seconds: 3600 },
      { host: "two.test" },
    );
    expect(r.statusCode).toBe(201);
    const list = json(
      await w.call(null, "GET", "/api/tournament/sessions", undefined, { host: "two.test" }),
    ).sessions as Record<string, unknown>[];
    expect(list).toMatchObject([{ instructions_url: LINK }]);
  });
});
