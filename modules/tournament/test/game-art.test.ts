// A session's game art kept on the event's own files (#1039): screens read covers only from the
// event's hostname (contracts/screen.md, Game art), so art found on Steam or pasted as a link is
// copied once, re-encoded, and served from the platform host; it goes with the session.
import type pg from "pg";
import sharp from "sharp";
import { withTenant } from "@lanstage/kit";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { PENDING_GRACE_MS, sweepFiles } from "../src/file-drops.js";
import {
  DATABASE_URL,
  TRUNCATE,
  createSession,
  freshDatabase,
  json,
  sessionOf,
  world,
  type World,
} from "./helpers.js";
import { artImage } from "./art-image.js";

let pool: pg.Pool;
let w: World;

const QUAKE = { id: null, name: "Old Quake" };
const STEAM = "https://store.steampowered.com/app/2310/Quake/";
const patch = (id: string, body: Record<string, unknown>) =>
  w.call("lead", "PATCH", `/api/tournament/sessions/${id}`, body);
const artOf = (s: object) => (s as { game: { art_url: string | null } }).game.art_url;
/** The art as a guest's browser (and the screen, through the edge) reads it. */
const guestRead = (url: string) => w.call(null, "GET", url);
/**
 * The quota once the replaced copy's bytes are given back: never inline, by the upkeep's sweep
 * of the files the commit recorded to drop (file-drops.ts, #1431).
 */
const reservedAfterSweep = async (bytes: number) => {
  await withTenant("demo", () => sweepFiles(w.deps));
  expect(w.reserved).toBe(bytes);
};

describe.skipIf(!DATABASE_URL)("a session's game art on the event's files", () => {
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

  test("found art is copied and served from the event's host, as screens need", async () => {
    const s = await createSession(w, { game: QUAKE });
    const url = artOf(s);
    // A path on the event's hostname: the screen's cover check (modules/screen/src/stage/art.ts).
    expect(url).toMatch(/^\/api\/tournament\/art\/ga_[A-Za-z0-9_-]+\.webp$/);
    expect(w.artRead).toEqual(["https://art.test/Old-Quake.jpg"]);
    const r = await guestRead(url as string);
    expect(r.statusCode).toBe(200);
    expect(r.headers["content-type"]).toBe("image/webp");
    const meta = await sharp(r.rawPayload).metadata();
    expect(meta).toMatchObject({ format: "webp", width: 460, height: 215 });
    // Counted on the event's quota, offered to its own bucket like the other files.
    expect(w.reserved).toBe(r.rawPayload.length);
    expect(w.files.offers.map((o) => o.path)).toEqual([`art/${url?.split("/").pop() ?? ""}`]);
  });

  test("a large picture is made small enough for a card", async () => {
    w.artBytes = await artImage(4000, 2000);
    const s = await createSession(w, { game: QUAKE });
    const r = await guestRead(artOf(s) as string);
    expect(await sharp(r.rawPayload).metadata()).toMatchObject({ width: 1280, height: 640 });
  });

  test("a save that keeps the game keeps the copy without reading the link again", async () => {
    const s = await createSession(w, { game: QUAKE });
    const r = await patch(s.id, { game: QUAKE, label: "Final" });
    expect(r.statusCode).toBe(200);
    expect(artOf(sessionOf(r))).toBe(artOf(s));
    expect(w.artRead).toHaveLength(1);
  });

  test("new art replaces the copy: the old one goes, with its bytes", async () => {
    const s = await createSession(w, { game: QUAKE });
    const old = artOf(s) as string;
    w.artBytes = await artImage(300, 100);
    const r = await patch(s.id, { game: { ...QUAKE, art: STEAM } });
    const now = artOf(sessionOf(r)) as string;
    expect(now).not.toBe(old);
    expect(w.artRead.at(-1)).toBe(
      "https://cdn.cloudflare.steamstatic.com/steam/apps/2310/header.jpg",
    );
    expect((await guestRead(old)).statusCode).toBe(404);
    const fresh = await guestRead(now);
    expect(fresh.statusCode).toBe(200);
    await reservedAfterSweep(fresh.rawPayload.length);
  });

  test("a catalogue game drops the copy: its art is the catalogue's", async () => {
    const s = await createSession(w, { game: QUAKE });
    const r = await patch(s.id, { game: { id: "g_arena" } });
    expect(artOf(sessionOf(r))).toBeNull();
    expect((await guestRead(artOf(s) as string)).statusCode).toBe(404);
    await reservedAfterSweep(0);
  });

  test("removing the session removes its copy", async () => {
    const s = await createSession(w, { game: QUAKE });
    const r = await w.call("lead", "DELETE", `/api/tournament/sessions/${s.id}`);
    expect(r.statusCode).toBe(204);
    expect((await guestRead(artOf(s) as string)).statusCode).toBe(404);
    await reservedAfterSweep(0);
  });

  test("two sessions of one game each keep their own copy", async () => {
    const a = await createSession(w, { game: QUAKE, label: "A" });
    const b = await createSession(w, { game: QUAKE, label: "B" });
    expect(artOf(a)).not.toBe(artOf(b));
    await w.call("lead", "DELETE", `/api/tournament/sessions/${a.id}`);
    expect((await guestRead(artOf(b) as string)).statusCode).toBe(200);
  });

  test("art that cannot be read keeps its link, and a later save copies it", async () => {
    w.artBytes = null;
    const s = await createSession(w, { game: QUAKE });
    expect(artOf(s)).toBe("https://art.test/Old-Quake.jpg");
    expect(w.reserved).toBe(0);
    w.artBytes = Buffer.from("not an image at all");
    const still = await patch(s.id, { game: QUAKE, label: "Again" });
    expect(artOf(sessionOf(still))).toBe("https://art.test/Old-Quake.jpg");
    w.artBytes = await artImage(460, 215);
    const r = await patch(s.id, { game: QUAKE, label: "Final" });
    expect(artOf(sessionOf(r))).toMatch(/^\/api\/tournament\/art\//);
  });

  test("pasting the same art link again on a locked session is no change of game", async () => {
    const s = await createSession(w, { game: { ...QUAKE, art: STEAM } });
    expect(artOf(s)).toMatch(/^\/api\/tournament\/art\//);
    await w.matches.lock(s.run_id);
    const r = await patch(s.id, { game: { ...QUAKE, art: STEAM } });
    expect(r.statusCode).toBe(200);
    expect(artOf(sessionOf(r))).toBe(artOf(s));
  });

  test("a write that fails after the copy keeps the old art; the copy goes with the sweep", async () => {
    const s = await createSession(w, { game: QUAKE });
    const before = w.reserved;
    const r = await patch(s.id, { game: { ...QUAKE, art: STEAM }, label: "x".repeat(61) });
    expect(r.statusCode).toBe(400);
    w.now = new Date(w.now.getTime() + PENDING_GRACE_MS + 1);
    await reservedAfterSweep(before);
    expect(w.files.offers).toHaveLength(2);
    const kept = json(await w.call(null, "GET", `/api/tournament/sessions/${s.id}`));
    expect(artOf(kept.session as { game: unknown })).toBe(artOf(s));
    expect((await guestRead(artOf(s) as string)).statusCode).toBe(200);
    const made = w.files.offers[1]?.path.split("/").pop() ?? "";
    expect((await guestRead(`/api/tournament/art/${made}`)).statusCode).toBe(404);
  });

  test("an unknown art file is 404, and a path out of the folder is refused", async () => {
    expect((await guestRead("/api/tournament/art/ga_nope.webp")).statusCode).toBe(404);
    // The edge's request checks refuse the encoded slash before the route runs.
    expect((await guestRead("/api/tournament/art/..%2Fsecret")).statusCode).toBe(400);
    expect((await guestRead("/api/tournament/art/..secret.webp")).statusCode).toBe(404);
  });

  test("a clone keeps its own copy in the new event", async () => {
    const s = await createSession(w, { game: QUAKE });
    w.series = { demo: true };
    const two = { host: "two.test" };
    const r = await w.call(
      "lead",
      "POST",
      "/api/tournament/clone",
      { source_tenant_id: "demo", shift_seconds: 3600 },
      two,
    );
    expect(r.statusCode).toBe(201);
    const list = json(await w.call(null, "GET", "/api/tournament/sessions", undefined, two))
      .sessions as { game: unknown }[];
    const copy = artOf(list[0] as { game: unknown }) as string;
    expect(copy).toMatch(/^\/api\/tournament\/art\//);
    expect(copy).not.toBe(artOf(s));
    expect((await w.call(null, "GET", copy, undefined, two)).statusCode).toBe(200);
    // The source event's file is not the new event's.
    expect((await w.call(null, "GET", artOf(s) as string, undefined, two)).statusCode).toBe(404);
  });
});
