// Who may open a footage item that is not out yet (#1052; contracts/tournament.md: "A crew right
// counts only where admin may be reached"): its sender anywhere, the crew only where the event's
// admin may be reached, nobody else.
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { processClips } from "../src/footage-clips.js";
import {
  DATABASE_URL,
  TRUNCATE,
  at,
  createSession,
  freshDatabase,
  key,
  sessionOf,
  world,
  type World,
} from "./helpers.js";
import { fileOf, mp4, share } from "./footage-world.js";
import type { FootageJson } from "./footage-world.js";

let pool: pg.Pool;
let w: World;

const VENUE = "10.0.0.5";
const OFF_SITE = "203.0.113.9";

/** A call on the event whose admin is reachable only from the venue, from `ip`. */
const onClosed = (who: string | null, url: string, ip: string, body?: Record<string, unknown>) =>
  w.app.inject({
    method: body === undefined ? "GET" : "POST",
    url,
    remoteAddress: "127.0.0.1",
    headers: {
      host: "closed.test",
      "x-forwarded-for": ip,
      ...(who === null ? {} : { cookie: `lanstage_session=${who}` }),
      ...(body === undefined ? {} : { "idempotency-key": key() }),
    },
    ...(body === undefined ? {} : { payload: body }),
  });

/** A pending clip from p1, transcoded, so it has a playable file and the original. */
async function pendingClip(host: string, tenant: string): Promise<string> {
  const s =
    host === "demo.test"
      ? await createSession(w)
      : sessionOf(
          await onClosed("lead", "/api/tournament/sessions", VENUE, {
            game: { id: "g_demo", name: "Demo Game" },
            label: "",
            starts_at: at(90).toISOString(),
            registration_closes_at: at(60).toISOString(),
            mode: "one_match",
          }),
        );
  const clip = fileOf("clutch.mov", mp4("HEVC"), "video/quicktime");
  const r = await share(w, "p1", [{ name: "session_id", value: s.id }, clip], { host });
  expect(r.statusCode, r.body).toBe(201);
  await processClips(w.deps, tenant);
  const f = r.json<{ footage: FootageJson }>().footage;
  return `/api/tournament/footage/${f.id}/file`;
}

describe.skipIf(!DATABASE_URL)("footage file access", () => {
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

  test("an outsider and another member get neither the pending file nor the original", async () => {
    const url = await pendingClip("demo.test", "demo");
    for (const who of [null, "p2", "stranger"]) {
      expect((await w.call(who, "GET", url)).statusCode).toBe(404);
      expect((await w.call(who, "GET", `${url}?original=1`)).statusCode).toBe(404);
    }
    expect((await w.call("mika", "GET", `${url}?original=1`)).statusCode).toBe(200);
  });

  test("off-site crew get neither the pending file nor the original; the sender still does", async () => {
    const url = await pendingClip("closed.test", "closed");
    for (const who of ["mika", "lead"]) {
      expect((await onClosed(who, url, OFF_SITE)).statusCode).toBe(404);
      expect((await onClosed(who, `${url}?original=1`, OFF_SITE)).statusCode).toBe(404);
    }
    // From the venue the crew right counts again.
    expect((await onClosed("mika", url, VENUE)).statusCode).toBe(200);
    expect((await onClosed("mika", `${url}?original=1`, VENUE)).statusCode).toBe(200);
    // The sender is a hub user: their own item is theirs from anywhere.
    expect((await onClosed("p1", url, OFF_SITE)).statusCode).toBe(200);
    expect((await onClosed("p1", `${url}?original=1`, OFF_SITE)).statusCode).toBe(200);
    expect((await onClosed("p2", url, OFF_SITE)).statusCode).toBe(404);
  });
});
