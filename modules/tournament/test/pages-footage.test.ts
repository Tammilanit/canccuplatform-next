// The footage pages (#951; mockup 25): the hub's "Share a moment" with the sender's own items, the
// ask on My sessions while a session is scored, and the crew's queue with the organiser's export
// and settings. Every control is a plain form.
import { pageProblems } from "@lanstage/ui";
import type pg from "pg";
import sharp from "sharp";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { DATABASE_URL, TRUNCATE, freshDatabase, json, world } from "./helpers.js";
import type { World } from "./helpers.js";
import { fileOf, mp4, multipart, startedSession } from "./footage-world.js";
import type { FootageJson, Part } from "./footage-world.js";
import type { RunView } from "../src/types.js";

let pool: pg.Pool;
let w: World;

const page = (who: string | null, url: string) =>
  w.app.inject({
    method: "GET",
    url,
    headers: { host: "demo.test", ...(who === null ? {} : { cookie: `lanstage_session=${who}` }) },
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
/** The hub's form, as the browser sends it. */
const send = (who: string, parts: Part[]) => {
  const body = multipart([
    { name: "idempotency_key", value: `form-${String(Math.random()).slice(2, 12)}` },
    ...parts,
  ]);
  return w.app.inject({
    method: "POST",
    url: "/footage",
    headers: { host: "demo.test", cookie: `lanstage_session=${who}`, "content-type": body.type },
    payload: body.payload,
  });
};
const photo = () =>
  sharp({ create: { width: 40, height: 30, channels: 3, background: "#3355aa" } })
    .png()
    .toBuffer();
const queue = async (state: string) =>
  json(await w.call("mika", "GET", `/api/tournament/footage?state=${state}`))
    .footage as FootageJson[];

describe.skipIf(!DATABASE_URL)("the footage pages", () => {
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

  test("Share a moment: the session, its players to tag, a file or a link, then where it stands", async () => {
    const s = await startedSession(w);
    const signedOut = await page(null, "/footage");
    expect(signedOut.statusCode).toBe(303);
    expect(signedOut.headers.location).toContain("/admin/sign-in");
    const r = await page("p1", `/footage?session=${s.id}`);
    expect(r.statusCode).toBe(200);
    expect(pageProblems(r.body)).toEqual([]);
    expect(r.body).toContain("Share a moment");
    expect(r.body).toContain("Demo Game Heat");
    expect(r.body).toContain('value="u_p2"');
    expect(r.body).not.toContain('value="u_p1"');
    expect(r.body).toContain('enctype="multipart/form-data"');
    const sent = await send("p1", [
      { name: "session_id", value: s.id },
      { name: "tagged", value: "u_p2" },
      fileOf("team.png", await photo(), "image/png"),
    ]);
    expect(sent.statusCode).toBe(303);
    expect(sent.headers.location).toContain(`/tournament/footage?session=${s.id}&done=`);
    const after = await page("p1", `/footage?session=${s.id}`);
    expect(after.body).toContain("Waiting for the crew");
    expect(after.body).toContain("tags: Player 2");
    const refused = await send("p1", [
      { name: "session_id", value: s.id },
      { name: "link", value: "https://files.example/x.mp4" },
    ]);
    expect(refused.headers.location).toContain("error=");
    expect(decodeURIComponent(String(refused.headers.location))).toContain("files.example");
  });

  test("the pages' own stylesheet is served", async () => {
    const css = await page(null, "/static/footage.css");
    expect(css.statusCode).toBe(200);
    expect(css.headers["content-type"]).toContain("text/css");
    expect(css.body).toContain(".trn-drop-zone");
  });

  test("My sessions asks for photos and clips while a session is scored", async () => {
    const s = await startedSession(w);
    expect((await page("p1", "/")).body).not.toContain("the scores are being settled");
    await w.matches.lock(s.run_id);
    const run = w.matches.runs.get(s.run_id) as RunView;
    const m = run.matches[0];
    if (m !== undefined) m.state = "scoring";
    run.revision += 1;
    await w.matches.emit(s.run_id, "matches.match.scoring_started", { match: m });
    const r = await page("p2", "/");
    expect(pageProblems(r.body)).toEqual([]);
    expect(r.body).toContain("Demo Game Heat: the scores are being settled");
    expect(r.body).toContain(`/tournament/footage?session=${s.id}`);
    // Only the session's players are asked (#1253).
    const other = await page("p7", "/");
    expect(other.statusCode).toBe(200);
    expect(other.body).not.toContain("the scores are being settled");
  });

  test("the crew's queue: approve, reject with a reason, pin, low sound, delete; the lead's export", async () => {
    const s = await startedSession(w);
    await send("p1", [
      { name: "session_id", value: s.id },
      fileOf("a.png", await photo(), "image/png"),
    ]);
    await send("p2", [
      { name: "session_id", value: s.id },
      fileOf("b.png", await photo(), "image/png"),
    ]);
    const [b, a] = await queue("pending");
    const desk = await page("mika", "/crew/footage");
    expect(desk.statusCode).toBe(200);
    expect(pageProblems(desk.body)).toEqual([]);
    expect(desk.body).toContain("To approve · 2");
    expect(desk.body).toContain("Player 1");
    expect(desk.body).toMatch(/· \d+ KB\s/); // a small photo is not "1 MB"
    expect(desk.body).not.toContain("Export footage");
    const ok = await post("mika", `/crew/footage/${a?.id ?? ""}`, {
      action: "approve",
      state: "pending",
    });
    expect(ok.statusCode).toBe(303);
    expect(ok.headers.location).toContain("done=");
    await post("mika", `/crew/footage/${b?.id ?? ""}`, {
      action: "reject",
      reason: "Blurry",
      state: "pending",
    });
    await post("mika", `/crew/footage/${a?.id ?? ""}`, { action: "pin", state: "approved" });
    expect(await queue("approved")).toMatchObject([{ id: a?.id, pinned: true }]);
    expect(await queue("rejected")).toMatchObject([{ id: b?.id, reason: "Blurry" }]);
    const approved = await page("mika", "/crew/footage?state=approved");
    expect(approved.body).toContain("Unpin");
    expect(approved.body).toContain("Show now");
    await post("mika", `/crew/footage/${b?.id ?? ""}`, { action: "delete", state: "rejected" });
    expect(await queue("rejected")).toEqual([]);
    const lead = await page("lead", "/crew/footage");
    expect(lead.body).toContain("Export footage");
    expect(lead.body).toContain("cdn.steamusercontent.com");
    const saved = await post("lead", "/crew/footage/settings", {
      hosts: "youtube.com\nmedal.tv",
      clip_mb: "100",
      photo_mb: "10",
      shows_per_hour: "4",
    });
    expect(saved.headers.location).toContain("done=");
    expect(json(await w.call("lead", "GET", "/api/tournament/footage/settings"))).toEqual({
      hosts: ["youtube.com", "medal.tv"],
      clip_mb: 100,
      photo_mb: 10,
      shows_per_hour: 4,
    });
  });

  test("a clip the codec step could not read says the screens skip it (#1253)", async () => {
    const s = await startedSession(w);
    await send("p1", [{ name: "session_id", value: s.id }, fileOf("c.mp4", mp4(), "video/mp4")]);
    await pool.query(`UPDATE tournament_footage SET codec = 'warn'`);
    const desk = await page("mika", "/crew/footage");
    expect(pageProblems(desk.body)).toEqual([]);
    expect(desk.body).toContain("The screens skip this clip: its format could not be converted.");
  });

  test("a link sent with its file is not shown as a file asked for; one with no copy is", async () => {
    const s = await startedSession(w);
    const link = (n: string) => ({ name: "link", value: `https://www.youtube.com/watch?v=${n}` });
    await send("p1", [{ name: "session_id", value: s.id }, link("both"), fileOf("c.mp4", mp4(), "video/mp4")]); // prettier-ignore
    const desk = async () => (await page("mika", "/crew/footage")).body;
    expect(await desk()).not.toContain("the file was asked for");
    await send("p2", [{ name: "session_id", value: s.id }, link("alone")]);
    expect((await desk()).match(/the file was asked for/g)).toHaveLength(1);
    const csv = await w.call("lead", "GET", "/api/tournament/footage/export");
    expect(csv.rawPayload.toString("latin1").match(/,file asked/g)).toHaveLength(1);
  });
});
