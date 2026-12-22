// The session's game (D15, D33, L6: the catalogue's, else a name and found art) and the change of
// its format between a bracket and none (the single match `<id>-m1` follows it).
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import {
  DATABASE_URL,
  TRUNCATE,
  at,
  createSession,
  freshDatabase,
  sessionOf,
  signUp,
  world,
  type World,
} from "./helpers.js";

let pool: pg.Pool;
let w: World;

const patch = (id: string, body: Record<string, unknown>) =>
  w.call("lead", "PATCH", `/api/tournament/sessions/${id}`, body);
const one = async (id: string) =>
  (await w.call(null, "GET", `/api/tournament/sessions/${id}`)).json<{
    matches: { id: string }[];
  }>();

describe.skipIf(!DATABASE_URL)("a session's game and its format", () => {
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

  test("a catalogue game takes its name from the catalogue; an unknown id is refused", async () => {
    const s = await createSession(w, { game: { id: "g_arena" }, label: "" });
    expect(s.game).toEqual({ id: "g_arena", name: "Demo Arena", art_url: null });
    // By the event's id, never its hostname: a module's read answers in every info-page mode.
    expect(w.catalogueAsked).toEqual(["demo"]);
    expect(w.artAsked).toEqual([]);
    const bad = await w.call("lead", "POST", "/api/tournament/sessions", {
      game: { id: "g_nope", name: "Nope" },
      starts_at: at(90).toISOString(),
      mode: "one_match",
    });
    expect(bad.statusCode).toBe(400);
  });

  test("a game the catalogue lacks gets art found from its name; a pasted link replaces it", async () => {
    // Which link the art comes from; copying it to the event's files is game-art.test.ts's.
    w.artBytes = null;
    const s = await createSession(w, { game: { id: null, name: "Old Quake" } });
    expect(s.game).toEqual({
      id: null,
      name: "Old Quake",
      art_url: "https://art.test/Old-Quake.jpg",
    });
    // A change that leaves the name keeps the art without asking again.
    await patch(s.id, { game: { id: null, name: "Old Quake" }, label: "Final" });
    expect(w.artAsked).toEqual(["Old Quake"]);
    const r = await patch(s.id, {
      game: { id: null, name: "Old Quake", art: "https://store.steampowered.com/app/2310/Quake/" },
    });
    expect((sessionOf(r).game as { art_url: string }).art_url).toBe(
      "https://cdn.cloudflare.steamstatic.com/steam/apps/2310/header.jpg",
    );
    const bad = await patch(s.id, { game: { id: null, name: "Old Quake", art: "ftp://x" } });
    expect(bad.statusCode).toBe(400);
  });

  test("a games module that is silent cannot refuse an id", async () => {
    w.catalogue = null;
    const s = await createSession(w, { game: { id: "g_x", name: "Kept" } });
    expect(s.game).toMatchObject({ id: "g_x", name: "Kept" });
  });

  test("a silent catalogue keeps the stored name on a change and refuses a new id with no name", async () => {
    const s = await createSession(w, { game: { id: "g_arena" }, label: "" });
    w.catalogue = null;
    const kept = await patch(s.id, { game: { id: "g_arena" }, label: "Final" });
    expect(kept.statusCode).toBe(200);
    expect(sessionOf(kept).game).toMatchObject({ id: "g_arena", name: "Demo Arena" });
    const fresh = await patch(s.id, { game: { id: "g_other" } });
    expect(fresh.statusCode).toBe(400);
  });

  test("the set-up form offers the catalogue's games and the art field", async () => {
    const r = await w.app.inject({
      method: "GET",
      url: "/crew/new",
      headers: { host: "demo.test", cookie: "lanstage_session=lead" },
    });
    expect(r.body).toContain('value="g_arena"');
    expect(r.body).toContain("Steam store link");
    expect(w.catalogueAsked).toEqual(["demo"]);
  });

  test("changing the format between a bracket and none adds or drops the single match", async () => {
    const s = await createSession(w, { template: "single_elimination", team_size: 1 });
    expect((await one(s.id)).matches).toEqual([]);
    await patch(s.id, { template: null });
    expect((await one(s.id)).matches.map((m) => m.id)).toEqual([`${s.id}-m1`]);
    // The match is there to be called: Announce (the run's step) sends it.
    await signUp(w, s.id, "p1", "p2");
    await w.matches.emit(s.run_id, "matches.run.step_taken", { step: "announce", match_id: null });
    expect(w.typed("tournament.match.called")).toHaveLength(1);
    await patch(s.id, { template: "single_elimination" });
    expect((await one(s.id)).matches).toEqual([]);
  });
});
