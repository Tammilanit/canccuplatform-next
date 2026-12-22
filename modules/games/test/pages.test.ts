/** The hub's Games pages (#1267, G5): the list, the search, the follow, one game's page, the states. */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type pg from "pg";
import {
  BLOCKS,
  DATABASE_URL,
  DELVERS,
  PAINTER,
  PILOTS,
  RACING,
  TRUNCATE,
  freshDatabase,
  world,
} from "./helpers.js";
import type { World } from "./helpers.js";

const MIN = 60_000;

/** The game ids of a section's rows, in their order. */
function rows(page: string, section: string): string[] {
  const start = page.indexOf(`id="${section}"`);
  if (start < 0) return [];
  const end = page.indexOf("</section>", start);
  return [...page.slice(start, end).matchAll(/data-game="([^"]+)"/g)].map((m) => m[1] ?? "");
}

describe.skipIf(!DATABASE_URL)("the hub's Games pages", () => {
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
  });

  const get = async (who: string | null, url: string, host = "demo.test") => {
    const r = await w.call(who, "GET", url, undefined, host);
    // The text as a browser shows it: the page escapes an apostrophe in a slot.
    return { status: r.statusCode, page: r.body.replaceAll("&#39;", "'"), headers: r.headers };
  };
  const form = (who: string | null, url: string) =>
    w.app.inject({
      method: "POST",
      url,
      headers: {
        host: "demo.test",
        "content-type": "application/x-www-form-urlencoded",
        ...(who === null ? {} : { cookie: `lanstage_session=${who}` }),
      },
      payload: "",
    });
  const minute = async (...games: [string, number][]) => {
    await w.counted(
      "demo",
      games.map(([name, players]) => ({ application_id: null, name, players })),
    );
    w.now = new Date(w.now.getTime() + MIN);
  };

  describe("the list", () => {
    beforeEach(async () => {
      await minute(["Racing League", 2], ["Space Pilots", 1], ["Pixel Painter", 1]);
      w.played.set(
        "demo",
        new Map([
          [RACING, 41 * 60],
          [PILOTS, 120],
        ]),
      );
    });

    it("Main games lead in their order, then the most played here", async () => {
      await w.call("admin", "PUT", "/api/games/featured", { game_ids: [BLOCKS, PILOTS] });
      const { status, page } = await get("member", "/");
      expect(status).toBe(200);
      expect(page).toContain("Main games");
      expect(rows(page, "main-games")).toEqual([BLOCKS, PILOTS]);
      expect(rows(page, "most-played")[0]).toBe(RACING);
      expect(page).toContain("2 playing now · 41 h here");
      expect(page).toContain("Nobody playing yet");
    });

    it("an ignored game never appears", async () => {
      await w.call("admin", "PUT", `/api/games/catalogue/${PAINTER}/ignored`);
      const { page } = await get("member", "/");
      expect(page).not.toContain("Pixel Painter");
      expect((await get("member", "/?q=pixel")).page).not.toContain("Pixel Painter");
    });

    it("a surge shows the hot card with its count", async () => {
      for (const n of [1, 3, 5]) await minute(["Space Pilots", n]);
      const { page } = await get("member", "/");
      expect(page).toContain("Hot now");
      expect(page).toMatch(/games-hot[\s\S]*Space Pilots[\s\S]*5[\s\S]*playing right now/);
    });

    it("a guest sees the counts and a sign-in card, never a star", async () => {
      const { status, page } = await get(null, "/");
      expect(status).toBe(200);
      expect(page).toContain("Follow games you like");
      expect(page).toContain("2 playing now");
      expect(page).not.toContain("/follow");
    });

    it("a member's stars follow and unfollow through Notify", async () => {
      w.follows.set("u_member", new Set([PILOTS]));
      const { page } = await get("member", "/");
      expect(page).toContain(`action="/games/${RACING}/follow"`);
      expect(page).toContain(`action="/games/${PILOTS}/unfollow"`);
      const r = await form("member", `/${RACING}/follow`);
      expect(r.statusCode).toBe(303);
      expect(r.headers.location).toBe(`/games/?followed=${RACING}`);
      expect(w.follows.get("u_member")?.has(RACING)).toBe(true);
      await form("member", `/${PILOTS}/unfollow`);
      expect(w.follows.get("u_member")?.has(PILOTS)).toBe(false);
    });

    it("a follow Notify refuses never says it was saved", async () => {
      w.follows.set("u_member", null);
      const r = await form("member", `/${DELVERS}/follow?q=dungeon`);
      expect(r.statusCode).toBe(303);
      expect(r.headers.location).toBe(`/games/?q=dungeon&notfollowed=${DELVERS}`);
      const after = await get("member", `/?q=dungeon&notfollowed=${DELVERS}`);
      expect(after.page).not.toContain("You follow");
      expect(after.page).toContain("Couldn't follow Dungeon Delvers");
      const g = await form("member", `/${PILOTS}/unfollow?back=game`);
      expect(g.headers.location).toBe(`/games/${PILOTS}?notunfollowed=${PILOTS}`);
      expect((await get("member", `/${PILOTS}?notunfollowed=${PILOTS}`)).page).toContain(
        "Couldn't unfollow Space Pilots",
      );
    });

    it("a followed link for a game the person does not follow says nothing", async () => {
      w.follows.set("u_member", new Set());
      const { page } = await get("member", `/?followed=${DELVERS}`);
      expect(page).not.toContain("You follow");
    });

    it("a guest's star goes to sign-in", async () => {
      const r = await form(null, `/${RACING}/follow`);
      expect(r.statusCode).toBe(303);
      expect(r.headers.location).toMatch(/^\/admin\/sign-in\?next=/);
    });

    it("with Notify down the list stands, without stars", async () => {
      w.follows.set("u_member", null);
      const { status, page } = await get("member", "/");
      expect(status).toBe(200);
      expect(rows(page, "most-played")[0]).toBe(RACING);
      expect(page).not.toContain("/follow");
    });
  });

  describe("the search and Following", () => {
    it("finds any listed game; one nobody played here says so, and stays off the lists", async () => {
      const { page } = await get("member", "/?q=dungeon");
      expect(rows(page, "search")).toEqual([DELVERS]);
      expect(page).toContain("Not played here yet");
      await form("member", `/${DELVERS}/follow?q=dungeon`);
      expect(w.follows.get("u_member")?.has(DELVERS)).toBe(true);
      const after = await get("member", `/?followed=${DELVERS}`);
      expect(after.page).toContain("You follow Dungeon Delvers");
      expect(rows(after.page, "following")).toEqual([DELVERS]);
      expect(after.page).toMatch(/id="following"[\s\S]*Not played here yet/);
      expect(rows(after.page, "most-played")).not.toContain(DELVERS);
      expect(
        (await w.call("member", "GET", "/api/games/catalogue")).json<{ games: unknown[] }>().games,
      ).toEqual([]);
    });

    it("a search that finds nothing says so", async () => {
      const { page } = await get("member", "/?q=zzzz");
      expect(page).toContain("No game on Discord's list is called that");
    });
  });

  describe("one game's page", () => {
    beforeEach(async () => {
      await minute(["Racing League", 3]);
      w.played.set("demo", new Map([[RACING, 120]]));
      await w.call("admin", "PUT", `/api/games/catalogue/${RACING}/note`, {
        note: "**Server:** racing.example.org\n- Team size 5",
      });
      const cur = (await w.call("admin", "GET", "/api/games/wiki")).json<{ revision: number }>();
      await w.call("admin", "PUT", "/api/games/wiki", {
        revision: cur.revision,
        main_url: "https://wiki.example.org/wiki/Main_Page",
        example_url: "https://wiki.example.org/wiki/Racing_League",
        example_game_id: RACING,
      });
      w.players.set(RACING, { names: ["nightowl", "PixelFox"], count: 3 });
    });

    it("a member sees the count, who plays, the store, the wiki and the crew's notes", async () => {
      const { status, page } = await get("member", `/${RACING}`);
      expect(status).toBe(200);
      expect(page).toContain("Racing League");
      expect(page).toMatch(/games-count">\s*<b>3<\/b>\s*<span>playing<br \/>right now/);
      expect(page).toContain("2 h played here");
      expect(page).toContain("nightowl");
      expect(page).toContain("and 1 more");
      expect(page).toContain('href="https://store.steampowered.com/app/1000001"');
      expect(page).toContain('href="https://wiki.example.org/wiki/Racing_League"');
      expect(page).toContain("<strong>Server:</strong> racing.example.org");
      expect(page).toContain("<li>Team size 5</li>");
    });

    it("a guest and a non-member get neither the notes nor the wiki link, nor names", async () => {
      for (const who of [null, "other"]) {
        const { status, page } = await get(who, `/${RACING}`);
        expect(status).toBe(200);
        expect(page).toMatch(/games-count">\s*<b>3<\/b>/);
        expect(page).not.toContain("wiki.example.org");
        expect(page).not.toContain("racing.example.org");
        expect(page).not.toContain("nightowl");
        expect(page).toContain('href="https://store.steampowered.com/app/1000001"');
      }
      expect((await get(null, `/${RACING}`)).page).toContain("Sign in");
    });

    it("the API answers the wiki link to members only", async () => {
      const wiki = async (who: string | null, url: string) =>
        (await w.call(who, "GET", url)).json<{ wiki?: unknown; games?: { wiki: unknown }[] }>();
      expect((await wiki("member", `/api/games/catalogue/${RACING}`)).wiki).not.toBeNull();
      for (const who of [null, "other"]) {
        expect((await wiki(who, `/api/games/catalogue/${RACING}`)).wiki).toBeNull();
        expect((await wiki(who, "/api/games/catalogue")).games?.[0]?.wiki).toBeNull();
        expect((await wiki(who, "/api/games/catalogue?q=racing")).games?.[0]?.wiki).toBeNull();
      }
    });

    it("no main page, no wiki row; no wiki page of its own, 'Our wiki'", async () => {
      await w.call("admin", "PUT", `/api/games/catalogue/${RACING}/wiki`, { none: true });
      expect((await get("member", `/${RACING}`)).page).toContain("Our wiki");
      const cur = (await w.call("admin", "GET", "/api/games/wiki")).json<{ revision: number }>();
      await w.call("admin", "PUT", "/api/games/wiki", { revision: cur.revision, main_url: null });
      const { page } = await get("member", `/${RACING}`);
      expect(page).not.toContain("Our wiki");
      expect(page).not.toContain("Wiki page");
    });

    it("a game nobody played here yet has its page, to follow", async () => {
      const { status, page } = await get("member", `/${DELVERS}`);
      expect(status).toBe(200);
      expect(page).toContain("Dungeon Delvers");
      expect(page).toContain("Not played here yet");
      expect(page).toContain(`action="/games/${DELVERS}/follow?back=game"`);
    });

    it("an ignored game is 'not listed here' and never named", async () => {
      await w.call("admin", "PUT", `/api/games/catalogue/${RACING}/ignored`);
      for (const id of [RACING, "g_1", "nope"]) {
        const { status, page } = await get("member", `/${id}`);
        expect(status).toBe(404);
        expect(page).toContain("Not listed here");
        expect(page).not.toContain("Racing League");
      }
    });

    it("a merged game opens the game it went into, with one line that says so", async () => {
      await minute(["Space Pilots", 1]);
      const { revision } = (await w.call("admin", "GET", `/api/games/catalogue/${PILOTS}`)).json<{
        revision: number;
      }>();
      await w.call("admin", "POST", `/api/games/catalogue/${PILOTS}/merge`, {
        into: RACING,
        revision,
      });
      const r = await get("member", `/${PILOTS}`);
      expect(r.status).toBe(303);
      expect(r.headers.location).toBe(`/games/${RACING}?moved=1`);
      expect((await get("member", `/${RACING}?moved=1`)).page).toContain(
        "This game is now listed as Racing League",
      );
    });
  });

  describe("the states", () => {
    it("before anyone plays: the empty list says so", async () => {
      const { page } = await get("member", "/");
      expect(page).toContain("Nobody is playing yet");
      // A real icon in its circle (sheet 10), not a typed mark.
      expect(page).toMatch(
        /games-state__mark--quiet[^>]*><span class="lanstage-i lanstage-i--users"/,
      );
    });

    it("Games down: the page says so plainly, with Try again", async () => {
      w.deps.db = {
        ...w.deps.db,
        tenant: () => Promise.reject(new Error("the database is down")),
      };
      const { status, page } = await get("member", "/");
      expect(status).toBe(503);
      expect(page).toContain("Games can't be shown");
      expect(page).toContain("Your follows are safe");
    });

    it("the CI stack's knob shows the down state for its shot, and only with the knob", async () => {
      expect((await get("member", "/?state=down")).status).toBe(200);
      w.deps.shotStates = true;
      const { status, page } = await get("member", "/?state=down");
      expect(status).toBe(503);
      expect(page).toContain("Games can't be shown");
    });

    it("the knob also draws a refusal and a follow whose hearing can't be read, for their shots", async () => {
      w.follows.set("u_member", new Set([DELVERS]));
      const followed = `/?followed=${DELVERS}&state=unread`;
      expect((await get("member", "/?state=refused")).status).toBe(200);
      expect((await get("member", followed)).page).toContain(`action="/games/${DELVERS}/hearing"`);
      w.deps.shotStates = true;
      const refused = await get("member", "/?state=refused");
      expect(refused.status).toBe(403);
      expect(refused.page).toContain("Couldn't do that");
      const unread = (await get("member", followed)).page;
      expect(unread).toContain("You follow Dungeon Delvers");
      expect(unread).toContain("How you hear it can't be shown right now");
    });

    it("Games off at the event: not here", async () => {
      const { status, page } = await get("member", "/", "off.test");
      expect(status).toBe(404);
      expect(page).toContain("Games are not at this event");
    });

    it("the info-page mode keeps a guest out, as every hub page", async () => {
      const { status } = await get(null, "/", "closed.test");
      expect(status).toBe(303);
    });

    it("serves its stylesheets and ui.css", async () => {
      for (const name of ["hub.css", "games.css", "game.css", "ui.css"]) {
        const r = await get(null, `/static/${name}`);
        expect(r.status).toBe(200);
        expect(r.headers["content-type"]).toMatch(/text\/css/);
      }
    });
  });
});
