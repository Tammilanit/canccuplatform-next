// A crew member plays too (#1036): the side they act on, the hub or the crew pages, decides how
// their score screen counts, never their rights. From the hub it is a player's draft in the game
// master's queue; on the crew pages it counts at once; and they settle their own match (mutual trust).
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { DATABASE_URL, TRUNCATE, errorCode, freshDatabase, json, world } from "./helpers.js";
import type { World } from "./helpers.js";
import { lockedHeat, png, sideOf, upload } from "./scoring-world.js";

let pool: pg.Pool;
let w: World;

type Screen = { id: string; state: string; source: string };

/** The hub's form post of a score screen, as `who`. */
async function fromHub(who: string, session: string) {
  const boundary = "----crewplays";
  const payload = Buffer.concat([
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="idempotency_key"\r\n\r\nhub-${String(Math.random()).slice(2, 12)}\r\n` +
        `--${boundary}\r\nContent-Disposition: form-data; name="screen"; filename="s.png"\r\nContent-Type: image/png\r\n\r\n`,
    ),
    await png(),
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
  return w.app.inject({
    method: "POST",
    url: `/sessions/${session}/screen`,
    headers: {
      host: "demo.test",
      cookie: `lanstage_session=${who}`,
      "content-type": `multipart/form-data; boundary=${boundary}`,
    },
    payload,
  });
}

/** The crew scoring page's form post of a score screen, as `who`. */
async function fromCrewPage(who: string, session: string, match: string) {
  const boundary = "----crewpage";
  const payload = Buffer.concat([
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="idempotency_key"\r\n\r\ncrew-${String(Math.random()).slice(2, 12)}\r\n` +
        `--${boundary}\r\nContent-Disposition: form-data; name="screen"; filename="s.png"\r\nContent-Type: image/png\r\n\r\n`,
    ),
    await png(),
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
  return w.app.inject({
    method: "POST",
    url: `/crew/sessions/${session}/score/${match}/screen`,
    headers: {
      host: "demo.test",
      cookie: `lanstage_session=${who}`,
      "content-type": `multipart/form-data; boundary=${boundary}`,
    },
    payload,
  });
}

const screens = async (base: string) =>
  json(await w.call("mika", "GET", `${base}/scoring`)).screens as Screen[];

describe.skipIf(!DATABASE_URL)("a crew member who plays", () => {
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

  test("the API: `as=player` is a player's draft, `as=crew` counts at once, whoever sends it", async () => {
    const { base } = await lockedHeat(w, ["mika", "p1"]);
    const asPlayer = await upload(w, "mika", `${base}/score-screens?as=player`, await png());
    expect(asPlayer.statusCode).toBe(201);
    expect(json(asPlayer).screen).toMatchObject({ state: "draft", source: "player" });
    const asCrew = await upload(w, "mika", `${base}/score-screens?as=crew`, await png());
    expect(json(asCrew).screen).toMatchObject({ state: "saved", source: "crew" });
    expect(w.matches.screenshots.map((x) => x.state)).toEqual(["draft", "saved"]);
    // The crew's side stays the crew's: a player cannot claim it.
    expect((await upload(w, "p1", `${base}/score-screens?as=crew`, await png())).statusCode).toBe(
      403,
    );
    // On the participant side a crew member is a player like any other: not theirs, not sent.
    const other = await lockedHeat(w, ["p2", "p3"]);
    const notMine = await upload(w, "mika", `${other.base}/score-screens?as=player`, await png());
    expect(errorCode(notMine)).toBe("not_a_player");
    const bad = await upload(w, "mika", `${base}/score-screens?as=judge`, await png());
    expect(errorCode(bad)).toBe("invalid_request");
  });

  test("signs up and uploads from the hub as a player; settles it on the crew pages", async () => {
    const { s, base } = await lockedHeat(w, ["mika", "p1", "p2"]);
    const hub = await w.app.inject({
      method: "GET",
      url: "/",
      headers: { host: "demo.test", cookie: "lanstage_session=mika" },
    });
    expect(hub.body).toContain(`action="/tournament/sessions/${s.id}/screen"`);

    const sent = await fromHub("mika", s.id);
    expect(sent.headers.location).toContain("done=Sent");
    const [draft] = await screens(base);
    expect(draft).toMatchObject({ state: "draft", source: "player" });
    expect(w.matches.screenshots.map((x) => x.state)).toEqual(["draft"]);

    // The same person on the crew pages: their own draft is theirs to add, their match to settle.
    const add = await w.call("mika", "POST", `/api/tournament/score-screens/${draft?.id}/decide`, {
      decision: "saved",
    });
    expect(add.statusCode).toBe(200);
    const placed = await w.call("mika", "PUT", `${base}/scoring`, {
      placed: ["mika", "p1", "p2"].map((p) => sideOf(w, s, p)),
    });
    expect(placed.statusCode).toBe(200);
    const ready = await w.call("mika", "POST", `${base}/scoring/ready`, {});
    expect(ready.statusCode).toBe(200);
  });

  test("a screen sent from the crew scoring page counts at once", async () => {
    const { s, base, match } = await lockedHeat(w, ["mika", "p1"]);
    const sent = await fromCrewPage("mika", s.id, match);
    expect(sent.statusCode).toBe(303);
    expect(await screens(base)).toEqual([
      expect.objectContaining({ state: "saved", source: "crew" }),
    ]);
  });

  test("while matches cannot be reached a sent screen shows as sending…, on both sides", async () => {
    const { s, match } = await lockedHeat(w, ["mika", "p1", "p2"]);
    w.matches.crewDown = true;
    const crewSent = await fromCrewPage("mika", s.id, match);
    expect(crewSent.headers.location).toContain(`done=${encodeURIComponent("Sending…")}`);
    const hubSent = await fromHub("p1", s.id);
    expect(hubSent.headers.location).toContain(`done=${encodeURIComponent("Sending…")}`);
    w.matches.crewDown = false;
    // Another crew member's page: the uploader's own would send mika's screen again.
    const crewPage = await w.app.inject({
      method: "GET",
      url: `/crew/sessions/${s.id}/score/${match}`,
      headers: { host: "demo.test", cookie: "lanstage_session=sanna" },
    });
    expect(crewPage.body).toContain("Sending…");
    // The player's is not in the game master's queue until matches has it.
    expect(crewPage.body).not.toContain("A player's screenshot: draft");
  });
});
