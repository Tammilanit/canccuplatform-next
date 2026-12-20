// The score-screen reader (contracts/tournament.md, The reader): on per event, a write-only key,
// a daily bound, a person confirms. A fake reader only: no test calls the provider.
import { rm } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { DATABASE_URL, TRUNCATE, errorCode, freshDatabase, json, world } from "./helpers.js";
import type { World } from "./helpers.js";
import { lockedHeat, png, readerOn, upload } from "./scoring-world.js";

let pool: pg.Pool;
let w: World;
const KEY = "sk-test-key-0123456789-abcd";

async function screen(): Promise<string> {
  const { base } = await lockedHeat(w, ["p1", "p2", "p3"]);
  const up = await upload(w, "mika", `${base}/score-screens`, await png());
  return (json(up).screen as { id: string }).id;
}
const read = (id: string) => w.call("mika", "POST", `/api/tournament/score-screens/${id}/read`, {});

describe.skipIf(!DATABASE_URL)("the score-screen reader", () => {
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

  test("off unless the lead turns it on and an integrations admin sets a key", async () => {
    const id = await screen();
    expect(errorCode(await read(id))).toBe("reader_off");
    expect(
      (await w.call("mika", "PUT", "/api/tournament/reader", { enabled: true })).statusCode,
    ).toBe(403);
    await w.call("lead", "PUT", "/api/tournament/reader", { enabled: true });
    expect(errorCode(await read(id))).toBe("reader_off");
    expect(json(await w.call("mika", "GET", "/api/tournament/reader"))).toMatchObject({
      enabled: true,
      available: false,
      key: { set: false },
    });
    expect(w.reader.sent).toHaveLength(0);
  });

  test("the key is write-only: sealed, the last four shown, audited without it", async () => {
    expect(
      (await w.call("lead", "PUT", "/api/tournament/reader/key", { api_key: KEY })).statusCode,
    ).toBe(403);
    const set = await w.call("admin", "PUT", "/api/tournament/reader/key", { api_key: KEY });
    expect(set.statusCode).toBe(200);
    expect(set.body).not.toContain(KEY);
    expect(json(set)).toMatchObject({ key: { set: true, last4: "abcd", rejected: false } });
    const stored = await pool.query<{ sealed: string }>(`SELECT sealed FROM tournament_reader`);
    expect(stored.rows[0]?.sealed).not.toContain(KEY);
    await w.call("admin", "PUT", "/api/tournament/reader/key", { api_key: `${KEY}-2` });
    await w.call("admin", "DELETE", "/api/tournament/reader/key");
    expect(w.audits.map((a) => a.action)).toEqual([
      "tournament.reader_key.set",
      "tournament.reader_key.replaced",
      "tournament.reader_key.revoked",
    ]);
    expect(JSON.stringify(w.audits)).not.toContain(KEY);
    expect(JSON.stringify(w.events())).not.toContain(KEY);
    expect(json(await w.call("lead", "GET", "/api/tournament/reader"))).toMatchObject({
      key: { set: false },
    });
  });

  test("an archived event's key cannot be revoked: 409 event_archived, the key stays", async () => {
    // Its key was set while the event was live; an archived event takes no writes to set one now.
    await pool.query(
      `INSERT INTO tournament_reader (tenant_id, provider, sealed, last4) VALUES ('archived', 'fake', 'sealed', 'abcd')`,
    );
    const res = await w.call("admin", "DELETE", "/api/tournament/reader/key", undefined, {
      host: "archived.test",
    });
    expect(res.statusCode).toBe(409);
    expect(errorCode(res)).toBe("event_archived");
    const stored = await pool.query<{ sealed: string | null }>(
      `SELECT sealed FROM tournament_reader WHERE tenant_id = 'archived'`,
    );
    expect(stored.rows[0]?.sealed).toBe("sealed");
    expect(w.audits).toEqual([]);
  });

  test("a read drafts the screen with the event's own key; only the cleaned picture and the game's name leave", async () => {
    await readerOn(w);
    const { base } = await lockedHeat(w, ["p1", "p2", "p3"]);
    const photo = await sharp({
      create: { width: 80, height: 40, channels: 3, background: "#222" },
    })
      .jpeg()
      .withExif({ IFD0: { Copyright: "somewhere private" } })
      .toBuffer();
    const up = await w.app.inject({
      method: "POST",
      url: `${base}/score-screens`,
      headers: {
        host: "demo.test",
        cookie: "lanstage_session=mika",
        "content-type": "image/jpeg",
        "idempotency-key": "jpeg-upload-1",
      },
      payload: photo,
    });
    const id = (json(up).screen as { id: string }).id;
    const r = await read(id);
    expect(r.statusCode).toBe(200);
    const drafted = (json(r).screen as { read: { players: { name: string; place: number }[] } })
      .read;
    expect(drafted.players[0]).toMatchObject({ name: "NOVA_x", place: 1 });
    expect(w.reader.sent).toHaveLength(1);
    expect(w.reader.sent[0]).toMatchObject({ key: KEY, game: "Demo Game", type: "image/jpeg" });
    expect((await sharp(w.reader.sent[0]?.bytes).metadata()).exif).toBeUndefined();
    expect(json(await w.call("mika", "GET", "/api/tournament/reader")).reads_today).toBe(1);
  });

  test("a daily bound; a provider error that billed nothing does not count", async () => {
    await readerOn(w);
    await w.call("lead", "PUT", "/api/tournament/reader", { daily_reads: 1 });
    const id = await screen();
    w.reader.fail = "service_down";
    const down = await read(id);
    expect(down.statusCode).toBe(502);
    expect(json(down).error).toMatchObject({ code: "reader_failed", reason: "service_down" });
    w.reader.fail = null;
    expect((await read(id)).statusCode).toBe(200);
    expect(errorCode(await read(id))).toBe("reader_limit");
    const log = await pool.query<{ outcome: string; counted: boolean }>(
      `SELECT outcome, counted FROM tournament_reads ORDER BY at, id`,
    );
    expect(log.rows.map((x) => [x.outcome, x.counted]).sort()).toEqual([
      ["ok", true],
      ["service_down", false],
    ]);
  });

  test("a screen whose file is gone uses none of the day's reads", async () => {
    await readerOn(w);
    const id = await screen();
    const kept = await pool.query<{ file: string }>(
      `SELECT file FROM tournament_screens WHERE id = $1`,
      [id],
    );
    await rm(join(w.deps.filesDir, "demo", "tournament", "screens", kept.rows[0]?.file ?? ""));
    expect((await read(id)).statusCode).toBe(404);
    expect(w.reader.sent).toEqual([]);
    expect((await pool.query(`SELECT 1 FROM tournament_reads`)).rowCount).toBe(0);
  });

  test("a refused key stops the reader until a key is set again", async () => {
    await readerOn(w);
    const id = await screen();
    w.reader.fail = "rejected";
    expect(errorCode(await read(id))).toBe("reader_key_rejected");
    w.reader.fail = null;
    expect(errorCode(await read(id))).toBe("reader_off");
    expect(json(await w.call("mika", "GET", "/api/tournament/reader"))).toMatchObject({
      available: false,
      key: { rejected: true },
    });
    await w.call("admin", "PUT", "/api/tournament/reader/key", { api_key: `${KEY}-new` });
    expect((await read(id)).statusCode).toBe(200);
  });

  test("an unreadable picture: the model's reason, and scoring by hand still works", async () => {
    await readerOn(w);
    const id = await screen();
    w.reader.fail = "unreadable";
    const r = await read(id);
    expect(json(r).error).toMatchObject({ code: "reader_failed", reason: "unreadable" });
    const shot = await pool.query<{ read: unknown }>(
      `SELECT read FROM tournament_screens WHERE id = $1`,
      [id],
    );
    expect(shot.rows[0]?.read).toBeNull();
  });
});
