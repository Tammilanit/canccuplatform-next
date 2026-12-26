/**
 * The hub's Games pages in the reader's language (#1604): the person's own choice (the
 * `lanstage_lang` cookie) first, else the event's (admin's `language` setting), English while admin
 * does not answer. Names people typed (games, nicks, the crew's note) are never translated.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type pg from "pg";
import { DATABASE_URL, DELVERS, RACING, TRUNCATE, freshDatabase, world } from "./helpers.js";
import type { World } from "./helpers.js";
import { text } from "./page-helpers.js";

const MIN = 60_000;

describe.skipIf(!DATABASE_URL)("the hub's Games pages in the reader's language", () => {
  let pool: pg.Pool;
  let w: World;
  beforeAll(async () => {
    pool = await freshDatabase();
  });
  afterAll(async () => {
    await pool.end();
  });
  beforeEach(async () => {
    await pool.query(`${TRUNCATE}, games_list`);
    await pool.query("UPDATE games_list_state SET version = 0");
    w = await world(pool);
    await w.refresh();
    await w.counted("demo", [{ application_id: null, name: "Racing League", players: 3 }]);
    w.now = new Date(w.now.getTime() + MIN);
    w.played.set("demo", new Map([[RACING, 1234 * 60]]));
  });

  /** A page as `who` reads it, with their own language choice when `lang` is given. */
  const read = async (who: string | null, url: string, lang?: string) => {
    const cookie = [
      ...(who === null ? [] : [`lanstage_session=${who}`]),
      ...(lang === undefined ? [] : [`lanstage_lang=${lang}`]),
    ].join("; ");
    const r = await w.app.inject({
      method: "GET",
      url,
      headers: { host: "demo.test", ...(cookie === "" ? {} : { cookie }) },
    });
    return { status: r.statusCode, body: r.body, words: text(r) };
  };

  it("reads in the person's own Finnish, whatever the event's language", async () => {
    const { status, body, words } = await read("member", "/", "fi");
    expect(status).toBe(200);
    expect(body).toContain('<html lang="fi">');
    expect(words).toContain("Pelit");
    expect(words).toContain("Eniten pelattu täällä");
    expect(body).toContain("3 pelaa nyt · 1\u00a0234 h täällä");
    expect(words).toContain("Racing League");
    expect(words).not.toContain("Most played here");
  });

  it("reads in the event's Finnish without a choice of the person's own", async () => {
    w.language.set("demo", "fi");
    const { body, words } = await read("member", "/");
    expect(body).toContain('<html lang="fi">');
    expect(words).toContain("Eniten pelattu täällä");
  });

  it("the person's own English wins over the event's Finnish", async () => {
    w.language.set("demo", "fi");
    const { body, words } = await read("member", "/", "en");
    expect(body).toContain('<html lang="en">');
    expect(words).toContain("Most played here");
  });

  it("reads in English on an English event, and while admin does not answer", async () => {
    for (const lang of ["en", null]) {
      w.language.set("demo", lang);
      const { body, words } = await read("member", "/");
      expect(body).toContain('<html lang="en">');
      expect(words).toContain("Most played here");
      expect(words).toContain("3 playing now · 1,234 h here");
    }
  });

  it("a guest's list and sign-in card read in Finnish", async () => {
    const { words } = await read(null, "/", "fi");
    expect(words).toContain("Seuraa pelejä, joista tykkäät");
    expect(words).toContain("Kirjaudu");
  });

  it("one game's page reads in Finnish, the crew's note and its day and time too", async () => {
    await w.call("admin", "PUT", `/api/games/catalogue/${RACING}/note`, { note: "Team size 5" });
    w.players.set(RACING, { names: ["nightowl", "PixelFox"], count: 3 });
    const { body, words } = await read("member", `/${RACING}`, "fi");
    expect(body).toContain('<html lang="fi">');
    expect(body).toMatch(/<span>pelaa<br \/>juuri nyt/);
    expect(words).toContain("Pelaajat tänään");
    expect(words).toContain("ja 1 muu");
    expect(words).toContain("Crew'n muistiinpanot");
    expect(words).toContain("Team size 5");
    // T0 is Friday 18 December, 18.00 in the event's Helsinki.
    expect(words).toMatch(/Päivitetty pe 18\.12\. klo 18\.0\d/);
    expect(words).toContain("Avaa Steam-kaupassa");
  });

  it("a follow's confirmation and a game not listed read in Finnish", async () => {
    w.follows.set("u_member", new Set([DELVERS]));
    const followed = await read("member", `/?followed=${DELVERS}`, "fi");
    expect(followed.words).toContain("Seuraat peliä Dungeon Delvers");
    expect(followed.words).toContain("Miten kuulet siitä");
    const missing = await read("member", "/g_00000000000000000", "fi");
    expect(missing.status).toBe(404);
    expect(missing.words).toContain("Ei listalla täällä");
  });

  it("the refusals read in Finnish: Games off at the event", async () => {
    const r = await w.app.inject({
      method: "GET",
      url: "/",
      headers: { host: "off.test", cookie: "lanstage_session=member; lanstage_lang=fi" },
    });
    expect(r.statusCode).toBe(404);
    expect(r.body).toContain('<html lang="fi">');
    expect(text(r)).toContain("Pelit eivät ole tässä tapahtumassa");
  });
});
