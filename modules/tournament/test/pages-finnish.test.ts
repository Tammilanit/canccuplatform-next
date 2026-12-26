// The visitors' pages and the For you cards in the reader's language (#1604): the person's own
// choice (the `lanstage_lang` cookie) first, else the event's (admin's `language` setting); the
// organisers' pages stay English. Times, days and numbers in the language's own format.
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { DATABASE_URL, TRUNCATE, createSession, freshDatabase, signUp, world } from "./helpers.js";
import type { World } from "./helpers.js";
import { fileOf, multipart, startedSession } from "./footage-world.js";
import type { Part } from "./footage-world.js";
import type { RunView } from "../src/types.js";

let pool: pg.Pool;
let w: World;

const cookieOf = (who: string | null, lang?: string) =>
  [
    who === null ? null : `lanstage_session=${who}`,
    lang === undefined ? null : `lanstage_lang=${lang}`,
  ]
    .filter((x) => x !== null)
    .join("; ");

const get = (who: string | null, url: string, lang?: string) =>
  w.app.inject({ method: "GET", url, headers: { host: "demo.test", cookie: cookieOf(who, lang) } });

const tap = (who: string, url: string, lang?: string) =>
  w.app.inject({
    method: "POST",
    url,
    headers: {
      host: "demo.test",
      cookie: cookieOf(who, lang),
      "content-type": "application/x-www-form-urlencoded",
    },
    payload: `idempotency_key=form-${String(Math.random()).slice(2, 12)}`,
  });

/** A form with a file field, as the browser sends it, in `lang`. */
const upload = (who: string, url: string, parts: Part[], lang: string) => {
  const body = multipart([
    { name: "idempotency_key", value: `form-${String(Math.random()).slice(2, 12)}` },
    ...parts,
  ]);
  return w.app.inject({
    method: "POST",
    url,
    headers: { host: "demo.test", cookie: cookieOf(who, lang), "content-type": body.type },
    payload: body.payload,
  });
};

const cards = async (who: string, query = "", lang?: string) =>
  (await get(who, `/api/tournament/me/summary${query}`, lang)).json<{ cards: unknown[] }>().cards;

async function take(runId: string, step: string) {
  const run = w.matches.runs.get(runId) as RunView;
  const s = run.steps.find((x) => x.step === step);
  if (s !== undefined) {
    s.state = "done";
    s.taken_at = w.now.toISOString();
  }
  run.revision += 1;
  await w.matches.emit(runId, "matches.run.step_taken", { step, match_id: null });
}

describe.skipIf(!DATABASE_URL)("the visitors' pages in Finnish", () => {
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

  test("My sessions reads in the person's own language, with Finnish times and days", async () => {
    await createSession(w, { label: "Opener", places: 1024 });
    const fi = (await get("p1", "/", "fi")).body;
    expect(fi).toContain('<html lang="fi">');
    expect(fi).toContain("<title>Omat kisat</title>");
    expect(fi).toContain('<a href="/tournament/standings">Tilanne</a>');
    expect(fi).toContain("Liity kisaan Demo Game Opener");
    // 19:30 in Helsinki on Thursday 29 October; a thousand with a no-break space.
    expect(fi).toContain('<span class="trn-row__time">19.30</span>');
    expect(fi).toContain("to 29.10.");
    expect(fi).toContain("1\u00a0024 paikkaa");
    expect(fi).not.toContain("My sessions");
    const en = (await get("p1", "/")).body;
    expect(en).toContain('<html lang="en">');
    expect(en).toContain("<title>My sessions</title>");
    expect(en).toContain('<span class="trn-row__time">19:30</span>');
    expect(en).toContain("Thu 29 Oct");
    expect(en).not.toContain("Omat kisat");
  });

  test("an event in Finnish reads Finnish without a choice; a person's English choice wins", async () => {
    await createSession(w, { label: "Opener" });
    w.language = "fi";
    expect((await get(null, "/champions")).body).toContain('<html lang="fi">');
    expect((await get(null, "/champions")).body).toContain("Kisojen voittajat");
    expect((await get(null, "/standings")).body).toContain("Ei vielä pisteitä");
    expect((await get("p1", "/footage")).body).toContain("<title>Jaa hetki</title>");
    const en = (await get("p1", "/", "en")).body;
    expect(en).toContain('<html lang="en">');
    expect(en).toContain("My sessions");
    // The organisers' pages stay English.
    const crew = (await get("lead", "/crew", "fi")).body;
    expect(crew).not.toContain('lang="fi"');
    expect(crew).toContain("Sessions");
  });

  test("a tap's word and a refusal come back in Finnish", async () => {
    const s = await createSession(w, { label: "Opener", places: 1 });
    const done = await tap("p1", `/sessions/${s.id}/join`, "fi");
    expect(decodeURIComponent(done.headers.location as string)).toBe(
      "/tournament/?done=Olet mukana.",
    );
    const full = await tap("p2", `/sessions/${s.id}/join`, "fi");
    expect(decodeURIComponent(full.headers.location as string)).toBe(
      "/tournament/?error=Kisa on täynnä.",
    );
    const english = await tap("p2", `/sessions/${s.id}/join`);
    expect(decodeURIComponent(english.headers.location as string)).toBe(
      "/tournament/?error=The session is full.",
    );
    const notice = (await get("p2", "/?error=Kisa%20on%20t%C3%A4ynn%C3%A4.", "fi")).body;
    expect(notice).toContain("Se ei onnistunut");
  });

  test("the For you cards speak the language asked, else the person's, else the event's", async () => {
    const s = await createSession(w, { mode: "team_best_of_n", team_size: 2, label: "5v5" });
    await signUp(w, s.id, "p1", "p2", "p3", "p4");
    expect(await cards("p3", "?lang=fi")).toMatchObject([
      { title: "Olet ilmoittautunut", text: "Demo Game 5v5" },
    ]);
    expect(await cards("p3", "", "fi")).toMatchObject([{ title: "Olet ilmoittautunut" }]);
    expect(await cards("p3", "?lang=en", "fi")).toMatchObject([{ title: "You're signed up" }]);
    w.matches.makeTeams(s.run_id, 2);
    await w.matches.emit(s.run_id, "matches.run.rooms_requested", {
      run_id: s.run_id,
      rooms: [
        { room_key: "team:tm_1", name: "Team 1", team_id: "tm_1" },
        { room_key: "team:tm_2", name: "Team 2", team_id: "tm_2" },
      ],
    });
    await take(s.run_id, "make_teams");
    expect(await cards("p3", "?lang=fi")).toMatchObject([
      { title: "Ottelusi", text: "Team 2 – Team 1 · Team 2" },
    ]);
    expect(await cards("p3")).toMatchObject([
      { title: "Your match", text: "Team 2 vs Team 1 · Team 2" },
    ]);
    await take(s.run_id, "announce");
    w.language = "fi";
    expect(await cards("p3")).toMatchObject([{ title: "Ottelusi kutsutaan" }]);
    // A language the platform has no texts for is no choice: the event's.
    expect(await cards("p3", "?lang=sv")).toMatchObject([{ title: "Ottelusi kutsutaan" }]);
  });

  test("Share a moment's refusal comes back in Finnish, by the API's code", async () => {
    const s = await startedSession(w);
    const text = fileOf("note.txt", Buffer.from("not a photo"), "text/plain");
    const fi = await upload("p1", "/footage", [{ name: "session_id", value: s.id }, text], "fi");
    expect(decodeURIComponent(fi.headers.location as string)).toBe(
      `/tournament/footage?session=${s.id}&error=Lähetä JPEG-, PNG- tai WebP-kuva tai MP4-, MOV- tai WebM-video.`,
    );
  });

  test("a refusal on a visitor's page answers a page in their language, back to the tournament", async () => {
    const s = await createSession(w, { label: "Opener" });
    const noFile = await upload("p1", `/sessions/${s.id}/screen`, [], "fi");
    expect(noFile.statusCode).toBe(400);
    expect(noFile.body).toContain('<html lang="fi">');
    expect(noFile.body).toContain("<title>Se ei onnistunut</title>");
    expect(noFile.body).toContain("Valitse ensin kuva.");
    expect(noFile.body).toContain('href="/tournament/"');
    expect(noFile.body).toContain("Takaisin turnaukseen");
    expect(noFile.body).not.toContain("/tournament/crew");
    const unknown = await get("p1", "/sessions/nope/sample-shot", "fi");
    expect(unknown.statusCode).toBe(404);
    expect(unknown.body).toContain('<html lang="fi">');
    expect(unknown.body).toContain("<title>Ei löytynyt</title>");
    const en = await upload("p1", `/sessions/${s.id}/screen`, [], "en");
    expect(en.body).toContain('<html lang="en">');
    expect(en.body).toContain("Choose a picture first.");
    expect(en.body).toContain("Back to the tournament");
    // The organisers' pages keep the organiser shell's error page.
    const crew = await get("lead", "/crew/sessions/nope/score/x", "fi");
    expect(crew.body).not.toContain('lang="fi"');
  });
});
