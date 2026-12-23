// Clips and photos from the people taking part (#951; contracts/tournament.md, Footage): the hub
// upload tagged to a session, links from the hosts the event allows with a saved copy, the crew's
// one queue, every item kept, the codec (D30 C) and the per-event storage.
import type pg from "pg";
import sharp from "sharp";
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { processClips } from "../src/footage-clips.js";
import {
  DATABASE_URL,
  TRUNCATE,
  errorCode,
  freshDatabase,
  json,
  world,
  type World,
} from "./helpers.js";
import { fileOf, mp4, share, startedSession } from "./footage-world.js";
import type { FootageJson } from "./footage-world.js";

let pool: pg.Pool;
let w: World;

const jpeg = () =>
  sharp({ create: { width: 80, height: 60, channels: 3, background: "#336699" } })
    .withMetadata({ exif: { IFD0: { Copyright: "secret place" } } })
    .jpeg()
    .toBuffer();

const item = (r: { json: () => unknown }) => (r.json() as { footage: FootageJson }).footage;

async function queue(state = "pending") {
  const r = await w.call("mika", "GET", `/api/tournament/footage?state=${state}`);
  expect(r.statusCode).toBe(200);
  return json(r) as { footage: FootageJson[]; counts: Record<string, number> };
}

describe.skipIf(!DATABASE_URL)("footage", () => {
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

  test("a photo from the hub, tagged to the session: re-encoded, counted, waiting for the crew", async () => {
    const s = await startedSession(w);
    const r = await share(w, "p1", [
      { name: "session_id", value: s.id },
      { name: "tagged", value: "u_p2" },
      { name: "tagged", value: "u_p3" },
      fileOf("team.jpg", await jpeg(), "image/jpeg"),
    ]);
    expect(r.statusCode).toBe(201);
    const f = item(r);
    expect(f).toMatchObject({
      kind: "photo",
      source: "hub",
      state: "pending",
      session: { id: s.id, name: "Demo Game Heat" },
      sender: { user_id: "u_p1", name: "Player 1" },
      tagged: [
        { user_id: "u_p2", name: "Player 2" },
        { user_id: "u_p3", name: "Player 3" },
      ],
      type: "image/jpeg",
    });
    expect(w.reserved).toBe(f.bytes);
    const stored = await w.call("mika", "GET", f.url ?? "");
    expect(stored.statusCode).toBe(200);
    // Re-encoded: a phone photo's metadata (its place among it) never reaches a screen.
    expect((await sharp(stored.rawPayload).metadata()).exif).toBeUndefined();
    expect((await queue()).footage.map((x) => x.id)).toEqual([f.id]);
    // Not approved: only the crew and the sender may open it.
    expect((await w.call("p2", "GET", f.url ?? "")).statusCode).toBe(404);
    expect((await w.call("p1", "GET", f.url ?? "")).statusCode).toBe(200);
  });

  test("the type, the size, the session and the tags are checked before anything is kept", async () => {
    const s = await startedSession(w);
    const text = await share(w, "p1", [
      { name: "session_id", value: s.id },
      fileOf("notes.txt", Buffer.from("hello there"), "text/plain"),
    ]);
    expect(text.statusCode).toBe(415);
    expect(errorCode(text)).toBe("unsupported_media_type");
    await w.call("lead", "PUT", "/api/tournament/footage/settings", { photo_mb: 1 });
    const big = await sharp({
      create: {
        width: 2000,
        height: 2000,
        channels: 3,
        background: "#888888",
        noise: { type: "gaussian", mean: 128, sigma: 60 },
      },
    })
      .png()
      .toBuffer();
    const tooBig = await share(w, "p1", [
      { name: "session_id", value: s.id },
      fileOf("big.png", big, "image/png"),
    ]);
    expect(tooBig.statusCode).toBe(413);
    expect(errorCode(tooBig)).toBe("file_too_large");
    const stranger = await share(w, "p1", [
      { name: "session_id", value: s.id },
      { name: "tagged", value: "u_p9" },
      fileOf("a.mp4", mp4(), "video/mp4"),
    ]);
    expect(stranger.statusCode).toBe(400);
    const nowhere = await share(w, "p1", [
      { name: "session_id", value: "s_none" },
      fileOf("a.mp4", mp4(), "video/mp4"),
    ]);
    expect(nowhere.statusCode).toBe(404);
    const empty = await share(w, "p1", [{ name: "session_id", value: s.id }]);
    expect(empty.statusCode).toBe(400);
    const outsider = await share(w, "stranger", [
      { name: "session_id", value: s.id },
      fileOf("a.mp4", mp4(), "video/mp4"),
    ]);
    expect(outsider.statusCode).toBe(403);
    expect(w.reserved).toBe(0);
    expect((await queue()).footage).toEqual([]);
  });

  test("a link: only from an allowed host, a copy saved when the host gives one, else the file is asked for", async () => {
    const s = await startedSession(w);
    const direct = "https://cdn.steamusercontent.com/ugc/123/shot.jpg";
    w.links.set(direct, { type: "image/jpeg", body: await jpeg() });
    const saved = item(
      await share(w, "p1", [
        { name: "session_id", value: s.id },
        { name: "link", value: direct },
      ]),
    );
    expect(saved).toMatchObject({ kind: "photo", copy: "saved", link: direct });
    expect(w.reserved).toBe(saved.bytes);
    const page = "https://www.youtube.com/watch?v=abc";
    const failed = item(
      await share(w, "p2", [
        { name: "session_id", value: s.id },
        { name: "link", value: page },
      ]),
    );
    expect(failed).toMatchObject({ kind: "link", copy: "failed", url: null, link: page });
    // #1253: the file came with the link, so nothing is missing and nobody is asked for it.
    const both = item(
      await share(w, "p3", [
        { name: "session_id", value: s.id },
        { name: "link", value: page },
        fileOf("b.mp4", mp4(), "video/mp4"),
      ]),
    );
    expect(both).toMatchObject({ kind: "clip", copy: "none", link: page });
    const elsewhere = await share(w, "p1", [
      { name: "session_id", value: s.id },
      { name: "link", value: "https://files.example/clip.mp4" },
    ]);
    expect(elsewhere.statusCode).toBe(400);
    expect(errorCode(elsewhere)).toBe("link_not_allowed");
    const plain = await share(w, "p1", [
      { name: "session_id", value: s.id },
      { name: "link", value: "http://youtu.be/abc" },
    ]);
    expect(errorCode(plain)).toBe("link_not_allowed");
    // The crew adds a host: its links are taken from then on.
    await w.call("lead", "PUT", "/api/tournament/footage/settings", {
      hosts: ["youtube.com", "files.example"],
    });
    expect(
      (
        await share(w, "p1", [
          { name: "session_id", value: s.id },
          { name: "link", value: "https://files.example/clip.mp4" },
        ])
      ).statusCode,
    ).toBe(201);
  });

  test("the host list keeps out addresses and the platform's own names", async () => {
    for (const host of ["10.0.0.5", "localhost", "tenants", "[::1]", "a b.example"]) {
      const r = await w.call("lead", "PUT", "/api/tournament/footage/settings", { hosts: [host] });
      expect(r.statusCode, host).toBe(400);
    }
    const r = await w.call("mika", "PUT", "/api/tournament/footage/settings", { photo_mb: 5 });
    expect(r.statusCode).toBe(403);
    const got = json(await w.call("mika", "GET", "/api/tournament/footage/settings"));
    expect(got).toMatchObject({ clip_mb: 200, photo_mb: 15, shows_per_hour: 3 });
    expect(got.hosts).toContain("cdn.steamusercontent.com");
  });

  test("an H.265 clip is made playable for the screens and its original kept (D30 C)", async () => {
    const s = await startedSession(w);
    const f = item(
      await share(w, "p1", [
        { name: "session_id", value: s.id },
        fileOf("clutch.mov", mp4("HEVC"), "video/quicktime"),
      ]),
    );
    expect(f).toMatchObject({ kind: "clip", codec: "pending" });
    await processClips(w.deps, "demo");
    const [done] = (await queue()).footage;
    expect(done).toMatchObject({ codec: "ok", type: "video/mp4" });
    expect(w.codec.calls).toEqual(["probe", "transcode"]);
    const played = await w.call("mika", "GET", done?.url ?? "");
    expect(played.body).toContain("from the transcode");
    const original = await w.call("mika", "GET", `${done?.url ?? ""}?original=1`);
    expect(original.rawPayload.includes("HEVC")).toBe(true);
    // The upload as sent is kept beside the playable one, and both count.
    expect(w.reserved).toBe((done?.bytes ?? 0) + mp4("HEVC").length);
  });

  test("an H.264 clip is only moved to the front for streaming; an unreadable one is a warning", async () => {
    const s = await startedSession(w);
    await share(w, "p1", [
      { name: "session_id", value: s.id },
      fileOf("fine.mp4", mp4(), "video/mp4"),
    ]);
    await share(w, "p2", [
      { name: "session_id", value: s.id },
      fileOf("odd.mp4", mp4("BROKEN"), "video/mp4"),
    ]);
    await processClips(w.deps, "demo");
    const byName = Object.fromEntries((await queue()).footage.map((x) => [x.sender.name, x]));
    expect(byName["Player 1"]).toMatchObject({ codec: "ok" });
    expect(byName["Player 2"]).toMatchObject({ codec: "warn" });
    expect(w.codec.calls.filter((c) => c === "transcode")).toEqual([]);
  });

  test("the crew approves, rejects with a reason, allows low sound and pins; rejected items stay", async () => {
    const s = await startedSession(w);
    const a = item(
      await share(w, "p1", [
        { name: "session_id", value: s.id },
        fileOf("a.jpg", await jpeg(), "image/jpeg"),
      ]),
    );
    const b = item(
      await share(w, "p2", [
        { name: "session_id", value: s.id },
        fileOf("b.mp4", mp4(), "video/mp4"),
      ]),
    );
    expect(
      (await w.call("p1", "PUT", `/api/tournament/footage/${a.id}`, { state: "approved" }))
        .statusCode,
    ).toBe(403);
    const ok = item(
      await w.call("mika", "PUT", `/api/tournament/footage/${a.id}`, {
        state: "approved",
        pinned: true,
      }),
    );
    expect(ok).toMatchObject({ state: "approved", pinned: true, sound: false });
    const no = await w.call("mika", "PUT", `/api/tournament/footage/${b.id}`, {
      state: "rejected",
      reason: "Not from this match",
    });
    expect(item(no)).toMatchObject({ state: "rejected", reason: "Not from this match" });
    const loud = item(
      await w.call("mika", "PUT", `/api/tournament/footage/${b.id}`, { sound: true }),
    );
    expect(loud.sound).toBe(true);
    const counts = (await queue()).counts;
    expect(counts).toEqual({ pending: 0, approved: 1, rejected: 1 });
    // Approved: anyone at the event may open it (the screens do); rejected stays the crew's.
    expect((await w.call(null, "GET", ok.url ?? "")).statusCode).toBe(200);
    expect((await w.call("p3", "GET", item(no).url ?? "")).statusCode).toBe(404);
    const mine = json(await w.call("p2", "GET", "/api/tournament/me/footage"))
      .footage as FootageJson[];
    expect(mine).toMatchObject([{ id: b.id, state: "rejected", reason: "Not from this match" }]);
    expect(
      (await w.call("mika", "PUT", `/api/tournament/footage/${a.id}`, { state: "maybe" }))
        .statusCode,
    ).toBe(400);
  });

  test("delete is the only way a file goes; a delete racing an approve leaves no half state", async () => {
    const s = await startedSession(w);
    const a = item(
      await share(w, "p1", [
        { name: "session_id", value: s.id },
        fileOf("a.jpg", await jpeg(), "image/jpeg"),
      ]),
    );
    const [approve, del] = await Promise.all([
      w.call("mika", "PUT", `/api/tournament/footage/${a.id}`, { state: "approved" }),
      w.call("sanna", "DELETE", `/api/tournament/footage/${a.id}`),
    ]);
    expect(del.statusCode).toBe(204);
    expect([200, 404]).toContain(approve.statusCode);
    expect((await w.call("mika", "GET", a.url ?? "")).statusCode).toBe(404);
    // The delete gives the bytes back after its answer is sent (idempotent() replies), not before.
    await vi.waitFor(() => {
      expect(w.reserved).toBe(0);
    });
    expect((await w.call("mika", "DELETE", `/api/tournament/footage/${a.id}`)).statusCode).toBe(
      404,
    );
    expect((await w.call("p1", "DELETE", `/api/tournament/footage/${a.id}`)).statusCode).toBe(403);
  });

  test("a retried upload with the same key keeps one item and counts its bytes once", async () => {
    const s = await startedSession(w);
    const parts = [
      { name: "session_id", value: s.id },
      fileOf("a.jpg", await jpeg(), "image/jpeg"),
    ];
    const first = item(await share(w, "p1", parts, { key: "same-key-1" }));
    const again = item(await share(w, "p1", parts, { key: "same-key-1" }));
    expect(again.id).toBe(first.id);
    expect((await queue()).footage).toHaveLength(1);
    expect(w.reserved).toBe(first.bytes);
  });

  test("one export per event: every file, rejected too, and a list of the links", async () => {
    const s = await startedSession(w);
    const a = item(
      await share(w, "p1", [
        { name: "session_id", value: s.id },
        { name: "tagged", value: "u_p2" },
        fileOf("a.jpg", await jpeg(), "image/jpeg"),
      ]),
    );
    await w.call("mika", "PUT", `/api/tournament/footage/${a.id}`, { state: "rejected" });
    await share(w, "p2", [
      { name: "session_id", value: s.id },
      { name: "link", value: "https://medal.tv/clips/xyz" },
    ]);
    expect((await w.call("mika", "GET", "/api/tournament/footage/export")).statusCode).toBe(403);
    const r = await w.call("lead", "GET", "/api/tournament/footage/export");
    expect(r.statusCode).toBe(200);
    expect(r.headers["content-type"]).toBe("application/x-tar");
    const tar = r.rawPayload;
    const names: string[] = [];
    for (let at = 0; at + 512 <= tar.length;) {
      const name = tar
        .subarray(at, at + 100)
        .toString("utf8")
        .replace(/\0.*$/s, "");
      if (name === "") break;
      const size = parseInt(
        tar
          .subarray(at + 124, at + 136)
          .toString("utf8")
          .trim(),
        8,
      );
      names.push(name);
      if (name.endsWith(".csv")) {
        const csv = tar.subarray(at + 512, at + 512 + size).toString("utf8");
        expect(csv.split("\n")[0]).toBe("session,game,who,tagged,time,state,file,link,copy");
        expect(csv).toContain("Demo Game Heat,Demo Game,Player 1,Player 2,");
        expect(csv).toContain("https://medal.tv/clips/xyz");
      }
      at += 512 + Math.ceil(size / 512) * 512;
    }
    expect(names).toEqual(["footage/links.csv", `footage/${a.id}.jpg`]);
    const queued = json(await w.call("mika", "GET", "/api/tournament/footage?state=rejected"));
    expect(queued.export).toEqual({ files: 1, bytes: a.bytes, links: 1 });
  });
});
