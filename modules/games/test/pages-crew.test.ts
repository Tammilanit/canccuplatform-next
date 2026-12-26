/**
 * The organiser's Games page (#1266, G6): Main games, Most played here, Ignored, who sees what.
 * The hub's Games pages are pages.test.ts.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type pg from "pg";
import type { Event } from "@lanstage/kit";
import { withTenant } from "@lanstage/kit";
import { handlePlatformEvent, handleTenantEvent } from "../src/consumer.js";
import { gameArt } from "../src/pages/pictures.js";
import {
  ARENA,
  BLOCKS,
  DATABASE_URL,
  PAINTER,
  PILOTS,
  RACING,
  TRUNCATE,
  freshDatabase,
  scalar,
  world,
} from "./helpers.js";
import type { World } from "./helpers.js";
import { location, open, post, text } from "./page-helpers.js";

describe.skipIf(!DATABASE_URL)("the organiser's Games page", () => {
  let pool: pg.Pool;
  let w: World;
  beforeAll(async () => {
    pool = await freshDatabase();
  });
  afterAll(async () => {
    await pool.end();
  });
  beforeEach(async () => {
    await pool.query(TRUNCATE);
    w = await world(pool);
    await w.refresh();
  });

  const featured = async () =>
    (await w.call("admin", "GET", "/api/games/catalogue")).json<{ featured: string[] }>().featured;
  const setFeatured = (ids: string[]) =>
    w.call("admin", "PUT", "/api/games/featured", { game_ids: ids });

  describe("who opens it", () => {
    it("sends a guest to sign in and back here", async () => {
      const r = await open(w, null, "/crew");
      expect(r.statusCode).toBe(303);
      expect(location(r)).toMatch(/sign-in\?next=%2Fgames%2Fcrew/);
    });

    it("sends a guest's form to sign in and back to the page, not to the form's address", async () => {
      const r = await post(w, null, "/crew/featured", { game_ids: "g_1" });
      expect(r.statusCode).toBe(303);
      expect(location(r)).toMatch(/sign-in\?next=%2Fgames%2Fcrew$/);
    });

    it("answers a form it cannot take with its own 4xx, not a failure", async () => {
      const big = await post(w, "admin", "/crew/featured", { game_ids: "x".repeat(70_000) });
      expect(big.statusCode).toBe(413);
      expect(text(big)).toContain("Couldn't do that");
      const odd = await w.app.inject({
        method: "POST",
        url: "/crew/featured",
        headers: {
          host: "demo.test",
          cookie: "lanstage_session=admin",
          "content-type": "text/csv",
        },
        payload: "a,b",
      });
      expect(odd.statusCode).toBe(415);
    });

    it("refuses a member without a games right with the No access page", async () => {
      const r = await open(w, "member", "/crew");
      expect(r.statusCode).toBe(403);
      expect(text(r)).toContain("No access");
    });

    it("draws the shell with Games current in the menu", async () => {
      const r = await open(w, "admin", "/crew");
      expect(r.statusCode).toBe(200);
      expect(r.headers["content-type"]).toContain("text/html");
      expect(r.body).toMatch(/<a[^>]*href="\/games\/crew"[^>]*aria-current="page"/);
      expect(r.headers["content-security-policy"]).toContain("nonce-");
    });

    it("leaves the bare page to the hub's Games page (#1267)", async () => {
      const r = await open(w, "admin", "/");
      expect(r.statusCode).toBe(200);
      expect(r.body).toContain("games-hub");
    });

    it("answers an unknown address with the not-found page, never raw JSON (#1590)", async () => {
      for (const path of ["/crew/nope", "/crew/games/x/y/z"]) {
        const r = await open(w, "admin", path);
        expect(r.statusCode, path).toBe(404);
        expect(r.headers["content-type"], path).toMatch(/^text\/html/);
        expect(text(r), path).toContain("Not found");
        expect(r.body, path).toContain('href="/games/crew"');
      }
    });

    it("answers Not found where Games are off", async () => {
      const r = await open(w, "admin", "/crew", "off.test");
      expect(r.statusCode).toBe(404);
    });
  });

  describe("an event admin", () => {
    it("sees Main games, Most played here, Ignored and the Wiki, and no typed names", async () => {
      await setFeatured([RACING, PILOTS]);
      await w.counted("demo", [
        { application_id: "100000000000000003", name: "Block Builders", players: 4 },
      ]);
      w.played.set(
        "demo",
        new Map([
          [BLOCKS, 27 * 60],
          [RACING, 41 * 60],
        ]),
      );
      const t = text(await open(w, "admin", "/crew"));
      for (const part of ["Main games", "Most played here", "Ignored", "Wiki", "Hot games"])
        expect(t).toContain(part);
      expect(t).toMatch(/1 Racing League/);
      // Main games say who plays now first; Most played here ranks by the hours.
      expect(t).toContain("Racing League 41 h here");
      expect(t).toContain("Block Builders 27 h here · 4 now");
      for (const gone of ["New on the list", "Show now", "word list", "Type a name"])
        expect(t).not.toContain(gone);
    });

    it("puts Ignored under Most played here, beside Main games, rows on one short line", async () => {
      await setFeatured([RACING]);
      const r = await open(w, "admin", "/crew");
      // Two columns (the plan): Main games, then one column of Most played here over Ignored.
      expect(r.body).toMatch(
        /gms-main-title[\s\S]*<div class="gms-column">\s*<section[^>]*gms-played-title[\s\S]*gms-ignored-title[\s\S]*<\/div>/,
      );
      const t = text(r);
      expect(t).toContain("Racing League Not played here yet");
      expect(t).not.toContain("Not played yet at this event");
      // The plan's grip, which a mouse drags.
      expect(r.body).toMatch(/class="gms-grip"[^>]*>⠿</);
    });

    it("says a main game's players as the phone's short line on every width, and marks Ignored by's dropped word", async () => {
      await setFeatured([BLOCKS]);
      await w.counted("demo", [
        { application_id: "100000000000000003", name: "Block Builders", players: 4 },
      ]);
      await post(w, "crew", `/crew/games/${PAINTER}/ignore`);
      const r = await open(w, "admin", "/crew");
      // A computer's row has Move up, Move down and the badge too: "4 playing now · 33 h here" was cut.
      expect(r.body).not.toContain(" playing</span>");
      expect(r.body).toContain('<span class="gms-wide">Ignored </span>by crew');
      expect(text(r)).toContain("Block Builders 4 now");
    });

    it("shows a game with no art in its generated art in every list, never a letter tile (#1590)", async () => {
      await setFeatured([RACING]);
      await w.counted("demo", [{ application_id: "100000000000000003", name: "Block Builders" }]);
      w.played.set("demo", new Map([[BLOCKS, 900]]));
      expect((await w.call("admin", "PUT", `/api/games/catalogue/${ARENA}/ignored`)).statusCode).toBe(200); // prettier-ignore
      const body = (await open(w, "admin", "/crew")).body;
      for (const name of ["Racing League", "Block Builders", "Tactical Arena"])
        expect(body, name).toContain(`<img class="gms-icon" src="${gameArt(name)}"`);
      expect(body).not.toContain("gms-icon--none");
    });

    it("ranks Most played here by player-time, a main game marked", async () => {
      await setFeatured([RACING]);
      await w.counted("demo", [
        { application_id: "100000000000000003", name: "Block Builders" },
        { application_id: "100000000000000004", name: "Tactical Arena" },
      ]);
      w.played.set(
        "demo",
        new Map([
          [ARENA, 300],
          [BLOCKS, 900],
          [RACING, 60],
        ]),
      );
      const body = (await open(w, "admin", "/crew")).body;
      const played = body.slice(body.indexOf("Most played here"));
      const at = (name: string) => played.indexOf(name);
      expect(at("Block Builders")).toBeLessThan(at("Tactical Arena"));
      expect(at("Tactical Arena")).toBeLessThan(at("Racing League"));
      expect(text(await open(w, "admin", "/crew"))).toContain("Main game");
    });

    it("says when nobody has played yet, and points to Discord", async () => {
      const t = text(await open(w, "admin", "/crew"));
      expect(t).toContain("Nobody has played yet");
      expect(t).toContain("No main games yet");
      expect(t).toContain("Nothing is ignored");
    });

    it("says so when the player-time cannot be read, and still lists the games", async () => {
      await w.counted("demo", [{ application_id: "100000000000000003", name: "Block Builders" }]);
      w.played.set("demo", null);
      const t = text(await open(w, "admin", "/crew"));
      expect(t).toContain("Play time can't be read right now");
      expect(t).toContain("Block Builders");
    });
  });

  describe("Main games", () => {
    it("adds a game found on Discord's list, audited", async () => {
      const found = text(await open(w, "admin", "/crew?add_q=kart"));
      expect(found).toContain("Kart Party");
      expect(found).toContain("Not played here yet");
      const r = await post(w, "admin", "/crew/featured", {
        op: "add",
        game_id: "g_100000000000000005",
      });
      expect(r.statusCode).toBe(303);
      expect(location(r)).toMatch(/^\/games\/crew/);
      expect(await featured()).toEqual(["g_100000000000000005"]);
      expect(w.audit.at(-1)?.action).toBe("games.featured.set");
    });

    it("marks a search result that is already a main game", async () => {
      await setFeatured([RACING]);
      expect(text(await open(w, "admin", "/crew?add_q=racing"))).toContain("Already a main game");
    });

    it("removes, moves and reorders", async () => {
      await setFeatured([RACING, PILOTS, BLOCKS]);
      await post(w, "admin", "/crew/featured", { op: "down", game_id: RACING });
      expect(await featured()).toEqual([PILOTS, RACING, BLOCKS]);
      await post(w, "admin", "/crew/featured", { op: "up", game_id: BLOCKS });
      expect(await featured()).toEqual([PILOTS, BLOCKS, RACING]);
      await post(w, "admin", "/crew/featured", { op: "remove", game_id: BLOCKS });
      expect(await featured()).toEqual([PILOTS, RACING]);
      await post(w, "admin", "/crew/featured", { op: "order", order: `${RACING},${PILOTS}` });
      expect(await featured()).toEqual([RACING, PILOTS]);
    });

    it("changes nothing when the list can't be read, and says so", async () => {
      await setFeatured([RACING, PILOTS]);
      const before = w.audit.length;
      // Valkey failing for a moment: the catalogue read answers 500.
      const down = vi.spyOn(w.cache, "get").mockRejectedValue(new Error("valkey down"));
      try {
        for (const fields of [
          { op: "remove", game_id: RACING },
          { op: "add", game_id: BLOCKS },
          { op: "order", order: `${PILOTS},${RACING}` },
        ]) {
          const r = await post(w, "admin", "/crew/featured", fields);
          expect(location(r)).toMatch(/^\/games\/crew\?error=/);
        }
      } finally {
        down.mockRestore();
      }
      expect(await featured()).toEqual([RACING, PILOTS]);
      expect(w.audit.length).toBe(before);
    });

    it("refuses an order that is not the list's own games", async () => {
      await setFeatured([RACING, PILOTS]);
      const r = await post(w, "admin", "/crew/featured", {
        op: "order",
        order: `${RACING},${ARENA}`,
      });
      expect(location(r)).toContain("error=");
      expect(await featured()).toEqual([RACING, PILOTS]);
    });
  });

  describe("Ignore", () => {
    it("ignores at once with Undo (#1603); Ignored says who and when, and Un-ignore brings it back", async () => {
      const r = await post(w, "crew", `/crew/games/${PAINTER}/ignore`);
      expect(r.statusCode).toBe(303);
      expect(r.headers.location).toBe(`/games/crew?ignored=${PAINTER}`);
      expect(w.audit.map((a) => a.action)).toContain("games.game.ignored");
      // The page it lands on offers Undo, whose way back is the un-ignore; packages/ui
      // undo.browser.test.ts runs this bar in Chromium: Undo posts it, then the page is drawn again.
      const landed = (await open(w, "admin", `/crew?ignored=${PAINTER}`)).body;
      expect(landed).toContain(
        `<div hidden data-lanstage-undo-bar data-undo-back="/games/crew/games/${PAINTER}/unignore" data-undo-method="POST" data-undo-strip="ignored" data-undo-reload>Pixel Painter ignored</div>`,
      );
      expect((await open(w, "admin", "/crew")).body).not.toContain("data-lanstage-undo-bar");
      const t = text(await open(w, "admin", "/crew"));
      // T0 is Friday 18:00 in Helsinki.
      expect(t).toMatch(/Pixel Painter Ignored by crew · Fri 18:00/);
      await post(w, "crew", `/crew/games/${PAINTER}/unignore`);
      expect(w.audit.map((a) => a.action)).toContain("games.game.unignored");
      expect(text(await open(w, "admin", "/crew"))).toContain("Nothing is ignored");
    });

    it("two people: once another un-ignored it, the page offers no Undo and a late one does no harm (#1603)", async () => {
      await post(w, "crew", `/crew/games/${PAINTER}/ignore`);
      await post(w, "admin", `/crew/games/${PAINTER}/unignore`);
      const landed = (await open(w, "crew", `/crew?ignored=${PAINTER}`)).body;
      expect(landed).not.toContain("data-lanstage-undo-bar");
      expect((await post(w, "crew", `/crew/games/${PAINTER}/unignore`)).statusCode).toBe(303);
      expect(text(await open(w, "admin", "/crew"))).toContain("Nothing is ignored");
    });

    it("finds a game to ignore on Discord's list", async () => {
      const t = text(await open(w, "ignorer", "/crew?ignore_q=pixel"));
      expect(t).toContain("Pixel Painter");
    });

    it("forgets who ignored a game when that person is deleted", async () => {
      await post(w, "crew", `/crew/games/${PAINTER}/ignore`);
      await handlePlatformEvent(w.deps, {
        id: "e1",
        type: "tenants.user.deleted",
        source: "tenants",
        data: { user_id: "u_crew" },
      } as unknown as Event);
      expect(
        await scalar(pool, "SELECT count(*)::int FROM games_entries WHERE ignored_by IS NOT NULL"),
      ).toBe(0);
      expect(text(await open(w, "admin", "/crew"))).toMatch(/Pixel Painter Ignored · Fri 18:00/);
    });

    it("forgets who ignored a game when the event's personal retention is reached", async () => {
      await post(w, "crew", `/crew/games/${PAINTER}/ignore`);
      const e = {
        id: "e2",
        type: "tenants.retention.reached",
        source: "tenants",
        tenant: "demo",
        data: { data_class: "personal" },
      } as unknown as Event;
      await withTenant("demo", () => handleTenantEvent(w.deps, e));
      expect(
        await scalar(
          pool,
          "SELECT count(*)::int FROM games_entries WHERE ignored_by_name IS NOT NULL",
        ),
      ).toBe(0);
      expect(
        await scalar(pool, "SELECT count(*)::int FROM games_entries WHERE status = 'hidden'"),
      ).toBe(1);
    });
  });

  describe("narrow crew", () => {
    beforeEach(async () => {
      await w.counted("demo", [{ application_id: "100000000000000003", name: "Block Builders" }]);
      await w.call("admin", "PUT", `/api/games/catalogue/${PAINTER}/ignored`);
    });

    it("with only the ignore right sees only Ignore and Un-ignore", async () => {
      const r = await open(w, "ignorer", "/crew");
      const t = text(r);
      expect(t).toContain("Ignore");
      expect(t).toContain("Un-ignore");
      for (const gone of [
        "Main games",
        "Links and notes",
        "Merge",
        "Change art",
        "Add to main games",
      ])
        expect(t).not.toContain(gone);
      // The games' crew see the games' settings read-only (#746): the wiki, but no form for it.
      expect(t).toContain("Wiki main page");
      expect(r.body).not.toContain(`action="/games/crew/wiki"`);
    });

    it("with only the notes right sees only Links and notes", async () => {
      const t = text(await open(w, "noter", "/crew"));
      expect(t).toContain("Links and notes");
      for (const gone of ["Un-ignore", "Ignore a game", "Main games", "Merge", "Change art"])
        expect(t).not.toContain(gone);
      expect(t).not.toMatch(/\bIgnore\b/);
    });

    it("refuses a write the person's right does not cover", async () => {
      const r = await post(w, "ignorer", "/crew/featured", { op: "add", game_id: RACING });
      expect(r.statusCode).toBe(403);
    });
  });

  it("refuses changes on an archived event in words", async () => {
    const r = await post(
      w,
      "admin",
      "/crew/featured",
      { op: "add", game_id: RACING },
      "archived.test",
    );
    expect(location(r)).toContain("error=");
    expect(decodeURIComponent(location(r))).toContain("archived");
  });

  it("serves its stylesheets and script, and links them on its pages", async () => {
    for (const f of ["ui.css", "games-crew.css", "games-hot.css", "games.js"]) {
      const r = await open(w, null, `/static/${f}`);
      expect(r.statusCode).toBe(200);
    }
    const page = (await open(w, "admin", "/crew/hot")).body;
    expect(page).toContain('href="/games/static/games-crew.css"');
    expect(page).toContain('href="/games/static/games-hot.css"');
  });
});
