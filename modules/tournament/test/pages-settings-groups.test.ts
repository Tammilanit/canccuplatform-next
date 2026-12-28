// The Settings tab grouped as frame r5-08b (#1230, the product owner on 2026-12-16): one wide card
// for the tournament's own settings, each group's fields on one row with its unit beside the box,
// the read-only rules as their own block after Save, and "Another tournament" with "Copy from the
// last event" in one card beside the AI reader, so no two cards of uneven height share a row.
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { DATABASE_URL, TRUNCATE, createSession, freshDatabase, world, type World } from "./helpers.js"; // prettier-ignore

let pool: pg.Pool;
let w: World;

const settings = async () =>
  (
    await w.app.inject({
      method: "GET",
      url: "/crew/settings",
      headers: { host: "demo.test", cookie: "lanstage_session=lead" },
    })
  ).body;

/** The markup from `from` up to the next card's opening, or to the end. */
function cardAt(body: string, from: number): string {
  const next = body.indexOf('<div class="lanstage-card', from + 1);
  return body.slice(from, next === -1 ? undefined : next);
}

describe.skipIf(!DATABASE_URL)("the tournament's Settings tab", () => {
  beforeAll(async () => {
    pool = await freshDatabase();
  });
  afterAll(async () => {
    await pool.end();
  });
  beforeEach(async () => {
    await pool.query(TRUNCATE);
    w = await world(pool);
    w.series = { demo_old: true };
    await createSession(w);
  });

  // #1672: titled as the tournament's other tabs, and said in the lead's words.
  test("is titled as the Sessions tab and says what it holds in plain words", async () => {
    const h1 = (body: string) => /<h1[^>]*>([\s\S]*?)<\/h1>/.exec(body)?.[1]?.trim();
    const sessions = await w.app.inject({
      method: "GET",
      url: "/crew",
      headers: { host: "demo.test", cookie: "lanstage_session=lead" },
    });
    const body = await settings();
    expect(h1(body)).toBe(h1(sessions.body));
    expect(h1(body)).not.toBe("Settings");
    expect(body).toContain(
      "Points, the final and timings. Start a new tournament, or copy the last event&#39;s.",
    );
  });

  test("the tournament's own settings are one wide card, above the band of the others", async () => {
    const body = await settings();
    const own = body.indexOf('<div class="lanstage-card trn-settings"');
    const band = body.indexOf('<div class="lanstage-band trn-settings-band">');
    expect(own).toBeGreaterThan(-1);
    expect(band).toBeGreaterThan(own);
    expect(body.slice(own, band)).toContain('name="champion_minutes"');
  });

  test("each group's fields share one row, the unit beside its box", async () => {
    const body = await settings();
    const rows = [...body.matchAll(/<div class="trn-boxes">([\s\S]*?)<\/div>\s*(?=<p|<div class="lanstage-strip|<details)/g)].map((m) => m[1] ?? ""); // prettier-ignore
    const names = (row: string) => [...row.matchAll(/name="(\w+)"/g)].map((m) => m[1]);
    // A session's times in the order the hall sees them (#1222), then the race to the final.
    expect(rows.map(names)).toContainEqual(["last_call_minutes", "lobby_minutes", "lobby_hold_minutes", "reveal_minutes"]); // prettier-ignore
    expect(rows.map(names)).toContainEqual(["final_size", "race_minutes"]);
    expect(rows.map(names)).toContainEqual(["champion_minutes", "finalist_intro_minutes", "finalist_card_seconds"]); // prettier-ignore
    expect(body).toMatch(/<span class="trn-box__field"\s*><input[^>]*name="champion_minutes"[^>]*\/><small class="trn-unit">min<\/small><\/span/); // prettier-ignore
    expect(body).toContain('href="/tournament/static/settings.css"');
    const css = await w.app.inject({ method: "GET", url: "/static/settings.css", headers: { host: "demo.test" } }); // prettier-ignore
    expect(css.statusCode).toBe(200);
    expect(css.body).toMatch(/\.trn-box__field \{\s*display: flex;/);
  });

  test("a session's times and the race: each box with its range and unit, a strip, saved (#1222)", async () => {
    const body = await settings();
    for (const [name, lo, hi, unit] of [
      ["last_call_minutes", 0, 240, "min before sign-up closes"],
      ["lobby_minutes", 0, 120, "min before the start"],
      ["lobby_hold_minutes", 0, 60, "min after the start"],
      ["reveal_minutes", 1, 30, "min"],
      ["race_minutes", 0, 360, "min around each session"],
    ] as const)
      expect(body).toMatch(new RegExp(`min="${String(lo)}"\\s+max="${String(hi)}"\\s+name="${name}"[^>]*/><small class="trn-unit">${unit}</small>`)); // prettier-ignore
    for (const label of [
      "A session on the screens",
      "Lobby holds",
      "Results hold",
      "The race to the final",
      "Race to the final",
    ])
      // prettier-ignore
      expect(body).toContain(label);
    // The session's strip (r5-08b's look): the times follow each other, the results lit.
    const strips = [...body.matchAll(/<div class="lanstage-strip"[^>]*>([\s\S]*?)<\/div>/g)].map((m) => m[1] ?? ""); // prettier-ignore
    const parts = (strip: string) => strip.replace(/<[^>]+>/g, "|").replace(/\s+/g, " ").split("|").map((x) => x.trim()).filter(Boolean); // prettier-ignore
    expect(strips.map(parts)).toContainEqual(["last call · 30 min before sign-up closes", "lobby · 15 min before to 10 min after the start", "the session", "results · 5 min"]); // prettier-ignore
    const t = (await w.call(null, "GET", "/api/tournament/tournaments")).json<{ tournaments: { id: string }[] }>().tournaments[0]?.id ?? ""; // prettier-ignore
    const saved = await w.app.inject({
      method: "POST",
      url: "/crew/settings",
      headers: { host: "demo.test", cookie: "lanstage_session=lead", "content-type": "application/x-www-form-urlencoded" }, // prettier-ignore
      payload: new URLSearchParams({ idempotency_key: "k-issue-1222", tournament_id: t, name: "Tournament", rank_1: "3", rank_2: "2", rest: "1", no_show: "0", final_size: "4", lobby_minutes: "20", last_call_minutes: "45", lobby_hold_minutes: "3", reveal_minutes: "8", race_minutes: "0" }).toString(), // prettier-ignore
    });
    expect(decodeURIComponent(String(saved.headers.location))).not.toContain("error");
    const got = (await w.call(null, "GET", "/api/tournament/tournaments")).json<{ tournaments: { settings: Record<string, unknown> }[] }>().tournaments[0]?.settings; // prettier-ignore
    expect(got).toMatchObject({ lobby_minutes: 20, last_call_minutes: 45, lobby_hold_minutes: 3, reveal_minutes: 8, race_minutes: 0 }); // prettier-ignore
    expect(await settings()).toContain("lobby · 20 min before to 3 min after the start");
  });

  test("the two holds say they keep the screens over a session that starts sooner (#1586)", async () => {
    const hint = /A session on the screens[\s\S]*?<p class="trn-hint">([\s\S]*?)<\/p>/.exec(await settings())?.[1] ?? ""; // prettier-ignore
    expect(hint.replace(/\s+/g, " ")).toContain(
      "Lobby holds and Results hold: each holds the screens even if the next session starts sooner.",
    );
  });

  test("the read-only rules are their own block, after the form and its Save", async () => {
    const body = await settings();
    const own = body.indexOf('<div class="lanstage-card trn-settings"');
    const card = cardAt(body, own);
    const save = card.indexOf(">Save<");
    const formEnd = card.indexOf("</form>");
    const rules = card.indexOf('class="trn-rules"');
    expect(save).toBeGreaterThan(-1);
    expect(formEnd).toBeGreaterThan(save);
    expect(rules).toBeGreaterThan(formEnd);
    expect(card.slice(rules)).toContain("Registration closes");
    expect(card.slice(rules)).toContain("Tie-break");
    expect(card.slice(0, formEnd)).not.toContain("Tie-break");
  });

  test("Another tournament and the copy from the last event are one card", async () => {
    const body = await settings();
    // The band's two cards share one height (settings.css), so no gap opens under the shorter.
    expect(body).toMatch(/<div class="lanstage-band trn-settings-band">\s*<div class="lanstage-card trn-more"/); // prettier-ignore
    const css = await w.app.inject({ method: "GET", url: "/static/settings.css", headers: { host: "demo.test" } }); // prettier-ignore
    expect(css.body).toMatch(
      /\.lanstage-band\.trn-settings-band > \.lanstage-card \{\s*align-self: stretch;/,
    );
    const card = cardAt(body, body.indexOf('<div class="lanstage-card trn-more"'));
    expect(card).toContain("Another tournament");
    expect(card).toContain("Copy from the last event");
    expect(card).toContain('id="clone"');
    expect(card).toContain('<option value="demo_old"');
  });

  // #1675: one plain sentence says where awards are given, not "(edited with scoring)".
  test("says where the crew gives awards, with and without the tournament's own", async () => {
    const said = "the crew gives them with the ⭐ on a player&#39;s row when scoring a session.";
    const none = await settings();
    expect(none).toContain(`No awards yet: ${said}`);
    expect(none).not.toContain("edited with");
    const mvp = { id: "mvp", name: "MVP", points: 2, icon: "star" };
    await pool.query(`UPDATE tournament_tournaments SET settings = settings || $1::jsonb`, [
      JSON.stringify({ award_types: [mvp] }),
    ]);
    expect(await settings()).toContain(`Awards: MVP 2; ${said}`);
  });
});
