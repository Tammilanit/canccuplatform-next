// Approved footage on the screens (#951): the scoring phase shows people's photos and clips with
// the session's scores over them, muted unless the crew allowed low sound, each a few times an
// hour at most, fair across players; and the bot's two ways in (#tournaments, #photos, D32 A).
import type pg from "pg";
import sharp from "sharp";
import { ServiceIdentity } from "@lanstage/kit";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { LIVE_SLOT_MS, SLOT_MS, fairOrder, footageNow } from "../src/footage-feed.js";
import type { Showable } from "../src/footage-feed.js";
import {
  DATABASE_URL,
  SERVICE_KEY,
  TRUNCATE,
  at,
  discordOf,
  errorCode,
  freshDatabase,
  json,
  world,
  type World,
} from "./helpers.js";
import { fileOf, mp4, multipart, share, startedSession } from "./footage-world.js";
import type { FootageJson, Part } from "./footage-world.js";
import type { RunView } from "../src/types.js";

const shown = (id: string, o: Partial<Showable> = {}): Showable => ({
  id,
  kind: "photo",
  url: `/api/tournament/footage/${id}/file`,
  sound: false,
  pinned: false,
  push_at: null,
  sender: "u_p1",
  name: "Player 1",
  tagged: [],
  created_at: 0,
  ...o,
});

describe("which item shows now", () => {
  test("each item at most `shows_per_hour` times an hour: the rest of the cycle shows none", () => {
    const items = [shown("a", { created_at: 2 }), shown("b", { created_at: 1, sender: "u_p2" })];
    // 3 an hour in 30 s slots: a cycle of 40 slots, the two items in its first two.
    expect(footageNow(items, 0, 3)?.item.id).toBe("a");
    expect(footageNow(items, SLOT_MS, 3)?.item.id).toBe("b");
    expect(footageNow(items, 2 * SLOT_MS, 3)).toBeNull();
    expect(footageNow(items, 40 * SLOT_MS, 3)?.item.id).toBe("a");
    expect(footageNow(items, 10_000, 3)?.until).toBe(SLOT_MS);
    expect(footageNow([], 0, 3)).toBeNull();
  });

  test("the live cycle's slot is longer: its page shows the item once, in full (#1089, q7)", () => {
    const items = [shown("a", { created_at: 2 }), shown("b", { created_at: 1, sender: "u_p2" })];
    const at = (now: number) => footageNow(items, now, 3, items, LIVE_SLOT_MS);
    expect(at(LIVE_SLOT_MS + 5_000)).toMatchObject({ item: { id: "b" }, since: LIVE_SLOT_MS, until: 2 * LIVE_SLOT_MS }); // prettier-ignore
    // Still 3 an hour: a cycle of 14 slots of 90 s.
    expect(at(2 * LIVE_SLOT_MS)).toBeNull();
    expect(at(14 * LIVE_SLOT_MS)?.item.id).toBe("a");
  });

  test("newest first, spread fairly across the people who sent them", () => {
    const items = [
      shown("p1-old", { created_at: 1 }),
      shown("p1-new", { created_at: 5 }),
      shown("p1-mid", { created_at: 3 }),
      shown("p2", { created_at: 4, sender: "u_p2" }),
      shown("p3", { created_at: 2, sender: "u_p3" }),
    ];
    expect(fairOrder(items).map((x) => x.id)).toEqual(["p1-new", "p2", "p3", "p1-mid", "p1-old"]);
  });

  test("a pinned item holds the screen; one pushed now goes first for one slot", () => {
    const items = [shown("a", { created_at: 2 }), shown("b", { created_at: 1, pinned: true })];
    expect(footageNow(items, 2 * SLOT_MS, 3)?.item.id).toBe("b");
    const pushed = [shown("a", { created_at: 2 }), shown("c", { push_at: 5 * SLOT_MS + 1 })];
    expect(footageNow(pushed, 5 * SLOT_MS + 2, 3)?.item.id).toBe("c");
    expect(footageNow(pushed, 6 * SLOT_MS + 2, 3)?.item.id).not.toBe("c");
  });
});

let pool: pg.Pool;
let w: World;

const SCREEN = new ServiceIdentity({ module: "screen", key: SERVICE_KEY });
const BOT = new ServiceIdentity({ module: "bot", key: SERVICE_KEY });

async function feed() {
  const r = await w.app.inject({
    method: "GET",
    url: "/internal/tournament/screen?tenant_id=demo",
    headers: { host: "tournament:8080", ...SCREEN.headers("tournament") },
  });
  expect(r.statusCode).toBe(200);
  return r.json<{
    phase: Record<string, unknown> | null;
    footage_spotlight: Record<string, unknown> | null;
    changes_at: string | null;
  }>();
}

/** The bot's call: a Discord picture or clip into the queue, by the service identity. */
async function fromBot(parts: Part[], identity = BOT) {
  const body = multipart(parts);
  return w.app.inject({
    method: "POST",
    url: "/internal/tournament/footage?tenant_id=demo",
    headers: {
      host: "tournament:8080",
      "content-type": body.type,
      ...identity.headers("tournament"),
    },
    payload: body.payload,
  });
}

const png = () =>
  sharp({ create: { width: 40, height: 30, channels: 3, background: "#aa3355" } })
    .png()
    .toBuffer();

async function scoring(s: { id: string; run_id: string }) {
  await w.matches.lock(s.run_id);
  const run = w.matches.runs.get(s.run_id) as RunView;
  const m = run.matches[0];
  if (m !== undefined) m.state = "scoring";
  run.revision += 1;
  await w.matches.emit(s.run_id, "matches.match.scoring_started", { match: m });
}

describe.skipIf(!DATABASE_URL)("footage on the screens and from the bot", () => {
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

  test("the scoring phase shows approved footage, muted, with the session's scores over it", async () => {
    const s = await startedSession(w);
    const up = await share(w, "p1", [
      { name: "session_id", value: s.id },
      { name: "tagged", value: "u_p2" },
      fileOf("a.png", await png(), "image/png"),
    ]);
    const f = up.json<{ footage: FootageJson }>().footage;
    await scoring(s);
    // Pending: nothing yet.
    expect((await feed()).phase).toMatchObject({ kind: "scoring", footage: null });
    await w.call("mika", "PUT", `/api/tournament/footage/${f.id}`, { state: "approved" });
    const phase = (await feed()).phase;
    expect(phase).toMatchObject({
      kind: "scoring",
      matches: [{ label: "Demo Game" }],
      footage: {
        id: f.id,
        kind: "photo",
        url: f.url,
        muted: true,
        volume: 0,
        name: "Player 1",
        tagged: ["Player 2"],
      },
    });
    await w.call("mika", "PUT", `/api/tournament/footage/${f.id}`, { sound: true });
    expect((await feed()).phase).toMatchObject({ footage: { muted: false, volume: 0.3 } });
  });

  test("between sessions the evening's footage is spotlit; while scored it plays under the scores (#1089)", async () => {
    const s = await startedSession(w);
    const up = await share(w, "p1", [
      { name: "session_id", value: s.id },
      fileOf("a.png", await png(), "image/png"),
    ]);
    const f = up.json<{ footage: FootageJson }>().footage;
    const before = await feed();
    expect(before.phase).toBeNull();
    expect(before.footage_spotlight).toBeNull();
    await w.call("mika", "PUT", `/api/tournament/footage/${f.id}`, { state: "approved" });
    const between = await feed();
    expect(between.footage_spotlight).toMatchObject({ id: f.id, kind: "photo", url: f.url, muted: true }); // prettier-ignore
    expect(between.changes_at).not.toBeNull();
    await scoring(s);
    const scored = await feed();
    expect(scored.phase).toMatchObject({ kind: "scoring", footage: { id: f.id } });
    expect(scored.footage_spotlight).toBeNull();
  });

  test("while a session is played its footage goes around the live cycle (#1089, q7)", async () => {
    const s = await startedSession(w);
    const up = await share(w, "p1", [
      { name: "session_id", value: s.id },
      fileOf("a.png", await png(), "image/png"),
    ]);
    const f = up.json<{ footage: FootageJson }>().footage;
    await w.matches.lock(s.run_id);
    expect((await feed()).phase).toMatchObject({ kind: "live", footage: null, footage_rotates: false }); // prettier-ignore
    // Shown now: which slots of the hour show an item depends on the clock, a push on nothing.
    await w.call("mika", "PUT", `/api/tournament/footage/${f.id}`, { state: "approved", show_now: true }); // prettier-ignore
    const live = await feed();
    expect(live.phase).toMatchObject({ kind: "live", footage: { id: f.id, url: f.url }, footage_rotates: true }); // prettier-ignore
    // The live slot (90 s): long enough for the cycle to turn to the page once, in full.
    const { since, until } = (live.phase as { footage: { since: string; until: string } }).footage;
    expect(Date.parse(until) - Date.parse(since)).toBe(90_000);
    expect(live.footage_spotlight).toBeNull();
    // The read comes again when the slot turns.
    expect(live.changes_at).not.toBeNull();
  });

  test("a link without a copy and a clip still being converted never reach a screen", async () => {
    const s = await startedSession(w);
    const link = (
      await share(w, "p1", [
        { name: "session_id", value: s.id },
        { name: "link", value: "https://youtu.be/abc" },
      ])
    ).json<{ footage: FootageJson }>().footage;
    const clip = (
      await share(w, "p2", [
        { name: "session_id", value: s.id },
        fileOf("c.mp4", mp4(), "video/mp4"),
      ])
    ).json<{ footage: FootageJson }>().footage;
    for (const id of [link.id, clip.id])
      await w.call("mika", "PUT", `/api/tournament/footage/${id}`, { state: "approved" });
    await scoring(s);
    expect((await feed()).phase).toMatchObject({ footage: null });
    const { processClips } = await import("../src/footage-clips.js");
    await processClips(w.deps, "demo");
    expect((await feed()).phase).toMatchObject({
      footage: { id: clip.id, kind: "clip", muted: true },
    });
  });

  // #1253: `warn` is a clip neither codec step could read: it may play black behind the scores.
  test("a clip the codec step could not read never reaches a screen", async () => {
    const s = await startedSession(w);
    const clip = (
      await share(w, "p2", [
        { name: "session_id", value: s.id },
        fileOf("c.mp4", mp4(), "video/mp4"),
      ])
    ).json<{ footage: FootageJson }>().footage;
    await w.call("mika", "PUT", `/api/tournament/footage/${clip.id}`, { state: "approved" });
    await pool.query(`UPDATE tournament_footage SET codec = 'warn' WHERE id = $1`, [clip.id]);
    await scoring(s);
    expect((await feed()).phase).toMatchObject({ footage: null });
  });

  test("#tournaments: a Discord clip lands in the queue, for the session started last", async () => {
    const s = await startedSession(w);
    w.now = at(100);
    const r = await fromBot([
      { name: "source", value: "discord" },
      { name: "source_ref", value: "1300000000000000001" },
      { name: "discord_user_id", value: discordOf("p2") },
      fileOf("clip.mp4", mp4(), "video/mp4"),
    ]);
    expect(r.statusCode).toBe(201);
    expect(r.json<{ footage: FootageJson }>().footage).toMatchObject({
      source: "discord",
      state: "pending",
      session: { id: s.id },
      sender: { user_id: "u_p2", name: "Player 2" },
    });
    const again = await fromBot([
      { name: "source", value: "discord" },
      { name: "source_ref", value: "1300000000000000001" },
      { name: "discord_user_id", value: discordOf("p2") },
      fileOf("clip.mp4", mp4(), "video/mp4"),
    ]);
    expect(again.statusCode).toBe(409);
    expect(errorCode(again)).toBe("footage_exists");
  });

  test("#photos: a picture a crew member reacted to is approved footage too (D32 A)", async () => {
    await startedSession(w);
    w.now = at(100);
    const r = await fromBot([
      { name: "source", value: "photos" },
      { name: "source_ref", value: "1300000000000000002" },
      { name: "discord_user_id", value: "1999999999999999999" },
      fileOf("hall.png", await png(), "image/png"),
    ]);
    expect(r.statusCode).toBe(201);
    expect(r.json<{ footage: FootageJson }>().footage).toMatchObject({
      source: "photos",
      state: "approved",
      sender: { user_id: null, name: "Discord member" },
    });
    const approved = json(await w.call("mika", "GET", "/api/tournament/footage?state=approved"));
    expect(approved.footage).toHaveLength(1);
  });

  test("only the bot calls in, and only when a session has started", async () => {
    const parts = [
      { name: "source", value: "discord" },
      { name: "source_ref", value: "1300000000000000003" },
      { name: "discord_user_id", value: discordOf("p2") },
      fileOf("clip.mp4", mp4(), "video/mp4"),
    ];
    expect((await fromBot(parts, SCREEN)).statusCode).toBe(403);
    const none = await fromBot(parts);
    expect(none.statusCode).toBe(409);
    expect(errorCode(none)).toBe("no_session");
  });
});
