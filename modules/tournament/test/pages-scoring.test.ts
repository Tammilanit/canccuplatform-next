// The scoring page (mockups plan-scoring, 23, 07): the three sources per person, the marked rows
// with their one decision, tap to place, ⭐ on a row, Score ready that waits for the marked rows,
// and after it the result with the lead's correction. Every control is a plain form.
import { pageProblems } from "@lanstage/ui";
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import {
  DATABASE_URL,
  TRUNCATE,
  createSession,
  freshDatabase,
  json,
  signUp,
  world,
} from "./helpers.js";
import type { World } from "./helpers.js";
import { lockRoster, lockedHeat, player, png, readerOn, sideOf, upload } from "./scoring-world.js";

let pool: pg.Pool;
let w: World;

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

describe.skipIf(!DATABASE_URL)("the scoring page", () => {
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

  async function scene() {
    const heat = await lockedHeat(w, ["p1", "p2", "p3"]);
    lockRoster(w, heat.s, ["p1", "p2"], ["p9"]);
    await readerOn(w);
    w.reader.screen = {
      players: [
        player("Player 2", 1, { kills: 12 }),
        player("Player 1", 2, { kills: 4 }),
        player("Player 9", 3),
      ],
      teams: [],
    };
    const shot = json(await upload(w, "mika", `${heat.base}/score-screens`, await png()))
      .screen as { id: string };
    await w.call("mika", "POST", `/api/tournament/score-screens/${shot.id}/read`, {});
    return { ...heat, url: `/crew/sessions/${heat.s.id}/score/${heat.match}` };
  }

  test("three sources side by side; marked rows wait; Score ready waits for them", async () => {
    const { url } = await scene();
    const r = await page("mika", url);
    expect(r.statusCode).toBe(200);
    expect(pageProblems(r.body)).toEqual([]);
    expect(r.body).toContain("Who played");
    expect(r.body).toContain("All three agree");
    expect(r.body).toContain("Possible: in the lobby, not registered");
    expect(r.body).toContain("Not in the lobby, not in the screenshots");
    expect(r.body).toMatch(/<b>2<\/b> rows need/);
    expect(r.body).toMatch(/MVP: Player 2/);
    expect(r.body).toContain("12 kills, the most in the match");
    // Score ready waits: its button is disabled while rows are marked.
    expect(r.body).toMatch(/<button class="[^"]*lanstage-button--lg"[^>]*disabled/);
    expect(r.body).toContain("Read from the screenshots");
  });

  test("a tap places, the decisions settle the rows, a ⭐ gives an award, Score ready publishes", async () => {
    const { s, url } = await scene();
    const tap = await post("mika", url, { op: "tap", side: sideOf(w, s, "p1") });
    expect(tap.statusCode).toBe(303);
    let body = (await page("mika", url)).body;
    expect(body).toContain("Placed by you");
    await post("mika", url, { op: "tap", side: sideOf(w, s, "p2") });
    await post("mika", url, { op: "row", key: "p:u_p9", status: "skip" });
    await post("mika", url, { op: "row", key: `e:${sideOf(w, s, "p3")}`, status: "no_show" });
    await post("mika", url, {
      op: "award",
      key: `e:${sideOf(w, s, "p1")}`,
      award: "mvp",
      name: "MVP",
      points: "",
    });
    body = (await page("mika", url)).body;
    expect(body).toContain("Every row is settled");
    expect(body).toContain("⭐ MVP +1");
    const ready = await post("mika", url, { op: "ready" });
    expect(ready.headers.location).toContain("done=Scored");
    const done = (await page("mika", url)).body;
    expect(done).toContain("Scored. The reveal is on the hall screen");
    expect(done).toMatch(/1st<\/span><b>Player 1<\/b> <span>4 pts/);
    expect(done).not.toContain("Correct the result");
    expect((await page("lead", url)).body).toContain("Correct the result");
    // The box opens from the button: a titled, compact form with the place now and Cancel.
    const box = (await page("lead", `${url}?correct=1`)).body;
    expect(box).toContain("Save the correction");
    expect(box).toContain("Cancel");
    expect(box).toMatch(/Change to:/);
    expect(box).toMatch(/Player 2 · now 2nd/);
    // Places run 1st first, took part last.
    expect(done.indexOf(">1st<")).toBeLessThan(done.indexOf(">2nd<"));
    const fixed = await post("lead", url, {
      op: "correct",
      user: "u_p2",
      rank: "1",
      reason: "The stage PC shows Player 2 won",
    });
    expect(fixed.headers.location).toContain("done=Corrected");
    const after = (await page("lead", url)).body;
    expect(after).toContain("The stage PC shows Player 2 won");
    // The history: newest first, with the time and the move.
    expect(after).toMatch(/\d\d:\d\d · Corrected: Player 2 2nd → 1st/);
    expect(after.indexOf("Corrected: Player 2")).toBeLessThan(after.indexOf("· Score ready"));
    // The leaderboards show the correction with its reason (D7).
    expect((await page("p1", "/standings")).body).toContain("The stage PC shows Player 2 won");
    expect((await page("lead", "/crew/standings")).body).toContain("Corrected results");
  });

  test("the result panel lists the places in order, then those who took part", async () => {
    const { s, url } = await scene();
    await post("mika", url, { op: "tap", side: sideOf(w, s, "p2") });
    await post("mika", url, { op: "tap", side: sideOf(w, s, "p1") });
    const body = (await page("mika", url)).body;
    const list = /<ol class="trn-sc__places">([\s\S]*?)<\/ol>/.exec(body)?.[1] ?? "";
    const at = (re: RegExp) => list.search(re);
    expect(at(/1st[\s\S]*Player 2/)).toBeGreaterThanOrEqual(0);
    expect(list.indexOf("Player 2")).toBeLessThan(list.indexOf("Player 1"));
    expect(list.indexOf("Player 1")).toBeLessThan(list.indexOf("Player 3"));
    expect(list.indexOf("2nd")).toBeLessThan(list.indexOf("took part"));
  });

  // #1253: a solo round's Save is enabled by the read's order, so it saves that order.
  test("solo rounds: Save round with the read's order and no taps saves the read's order", async () => {
    const heat = await lockedHeat(w, ["p1", "p2"], { mode: "solo_rounds", rounds: 2 });
    lockRoster(w, heat.s, ["p1", "p2"]);
    await readerOn(w);
    w.reader.screen = { players: [player("Player 2", 1), player("Player 1", 2)], teams: [] };
    const shot = json(await upload(w, "mika", `${heat.base}/score-screens`, await png()))
      .screen as { id: string };
    await w.call("mika", "POST", `/api/tournament/score-screens/${shot.id}/read`, {});
    const url = `/crew/sessions/${heat.s.id}/score/${heat.match}`;
    expect(json(await w.call("mika", "GET", `${heat.base}/scoring`)).order_from).toBe("read");
    expect((await page("mika", url)).body).toMatch(/<button[^>]*>Save round 1</);
    expect((await page("mika", url)).body).not.toMatch(/<button[^>]*disabled[^>]*>Save round 1</);
    const saved = await post("mika", url, { op: "round" });
    expect(decodeURIComponent(String(saved.headers.location))).not.toContain("error");
    const sheet = json(await w.call("mika", "GET", `${heat.base}/scoring`));
    expect(sheet.games).toEqual([[sideOf(w, heat.s, "p2"), sideOf(w, heat.s, "p1")]]);
  });

  // #1253: a bracket's session results come at its end; the page shows the match's own result.
  test("a scored bracket match shows its own result, and says the standings move at the end", async () => {
    const s = await createSession(w, { mode: "one_match", template: "single_elimination" });
    await signUp(w, s.id, "p1", "p2", "p3", "p4");
    await w.matches.lock(s.run_id, true);
    const m = w.matches.runs.get(s.run_id)?.matches[0];
    if (m === undefined) throw new Error("no match");
    const [a, b] = m.sides;
    if (a === undefined || b === undefined) throw new Error("no sides");
    const base = `/api/tournament/sessions/${s.id}/matches/${m.id}/scoring`;
    await w.call("mika", "PUT", base, { games: [[b.side_id, a.side_id]] });
    expect((await w.call("mika", "POST", `${base}/ready`, {})).statusCode).toBe(200);
    const body = (await page("mika", `/crew/sessions/${s.id}/score/${m.id}`)).body;
    expect(pageProblems(body)).toEqual([]);
    const list = /<ol class="trn-sc__results">([\s\S]*?)<\/ol>/.exec(body)?.[1] ?? "";
    expect(list).toMatch(new RegExp(`1st</span><b>${b.name}</b>`));
    expect(list).toMatch(new RegExp(`2nd</span><b>${a.name}</b>`));
    expect(body).toContain("the standings move when the bracket ends");
    expect(body).not.toContain("the standings are updated");
    expect(body).not.toContain(">History<");
  });

  test("a player's draft waits in the queue with its sender, until added or dismissed", async () => {
    const { base, url } = await scene();
    await upload(w, "p1", `${base}/score-screens`, await png());
    const body = (await page("mika", url)).body;
    expect(body).toContain("A player's screenshot: draft");
    expect(body).toContain("Sent by Player 1 from the hub");
    expect(body).toContain("Counts only if you add it");
  });

  test("a refused operation comes back as the page's error", async () => {
    const { url } = await scene();
    const r = await post("mika", url, { op: "ready" });
    expect(decodeURIComponent(String(r.headers.location))).toContain(
      "rows need you before Score ready",
    );
  });

  test("the hub: a player of a running session sends the score screen as a draft (D26 B)", async () => {
    const { s, url } = await scene();
    const hub = await page("p1", "/");
    expect(hub.body).toContain("Send the score screen");
    expect(hub.body).toContain(`action="/tournament/sessions/${s.id}/screen"`);
    expect((await page("p7", "/")).body).not.toContain("Send the score screen");
    const boundary = "----trnform";
    const bytes = await png();
    const payload = Buffer.concat([
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="idempotency_key"\r\n\r\nhub-shot-0001\r\n` +
          `--${boundary}\r\nContent-Disposition: form-data; name="screen"; filename="s.png"\r\nContent-Type: image/png\r\n\r\n`,
      ),
      bytes,
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]);
    const sent = await w.app.inject({
      method: "POST",
      url: `/sessions/${s.id}/screen`,
      headers: {
        host: "demo.test",
        cookie: "lanstage_session=p1",
        "content-type": `multipart/form-data; boundary=${boundary}`,
      },
      payload,
    });
    expect(sent.headers.location).toContain("done=Sent");
    expect((await page("mika", url)).body).toContain("Sent by Player 1 from the hub");
  });

  test("settings: the lead turns the reader on; only an integrations admin sees the key's form", async () => {
    const lead = (await page("lead", "/crew/settings")).body;
    expect(lead).toContain("AI reader for score screens");
    expect(lead).toContain("An event admin with the Integrations right sets the key.");
    const on = await post("lead", "/crew/settings/reader", { enabled: "true", daily_reads: "40" });
    expect(on.headers.location).toContain("done=Saved");
    expect(json(await w.call("lead", "GET", "/api/tournament/reader"))).toMatchObject({
      enabled: true,
      daily_reads: 40,
    });
  });
});
