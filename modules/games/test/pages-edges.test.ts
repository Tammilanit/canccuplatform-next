/**
 * The hub's Games pages at their edges (#1415): a star posted for a game merged since the page
 * opened, a refusal that is not about signing in, the sign-in card's way back, "How you hear it"
 * while Notify can't say, an unknown static file, and a wiki on the event's LAN.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type pg from "pg";
import {
  DATABASE_URL,
  DELVERS,
  PILOTS,
  RACING,
  TRUNCATE,
  freshDatabase,
  world,
} from "./helpers.js";
import type { World } from "./helpers.js";

describe.skipIf(!DATABASE_URL)("the hub's Games pages at their edges", () => {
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
    await w.counted("demo", [
      { application_id: null, name: "Racing League", players: 2 },
      { application_id: null, name: "Space Pilots", players: 1 },
    ]);
  });

  const get = async (who: string | null, url: string) => {
    const r = await w.call(who, "GET", url);
    return { status: r.statusCode, page: r.body.replaceAll("&#39;", "'"), headers: r.headers };
  };
  const post = (who: string | null, url: string, headers: Record<string, string> = {}) =>
    w.app.inject({
      method: "POST",
      url,
      headers: {
        host: "demo.test",
        "content-type": "application/x-www-form-urlencoded",
        ...(who === null ? {} : { cookie: `lanstage_session=${who}` }),
        ...headers,
      },
      payload: "",
    });

  it("a star for a game merged since the page opened follows the game it went into", async () => {
    const { revision } = (await w.call("admin", "GET", `/api/games/catalogue/${PILOTS}`)).json<{
      revision: number;
    }>();
    await w.call("admin", "POST", `/api/games/catalogue/${PILOTS}/merge`, {
      into: RACING,
      revision,
    });
    w.follows.set("u_member", new Set());
    const r = await post("member", `/${PILOTS}/follow`);
    expect(r.statusCode).toBe(303);
    expect(r.headers.location).toBe(`/games/?followed=${RACING}`);
    expect([...(w.follows.get("u_member") ?? [])]).toEqual([RACING]);
  });

  const mergeInto = async (id: string, into: string) => {
    const { revision } = (await w.call("admin", "GET", `/api/games/catalogue/${id}`)).json<{
      revision: number;
    }>();
    const r = await w.call("admin", "POST", `/api/games/catalogue/${id}/merge`, { into, revision });
    expect(r.statusCode).toBe(200);
  };

  it("a star for a game merged twice since the page opened follows the last game", async () => {
    await mergeInto(PILOTS, RACING);
    await mergeInto(RACING, DELVERS);
    w.follows.set("u_member", new Set());
    const r = await post("member", `/${PILOTS}/follow`);
    expect(r.headers.location).toBe(`/games/?followed=${DELVERS}`);
    expect([...(w.follows.get("u_member") ?? [])]).toEqual([DELVERS]);
  });

  it("a star for a game merged into one ignored since says it is not listed, and stores nothing", async () => {
    await mergeInto(PILOTS, RACING);
    expect((await w.call("admin", "PUT", `/api/games/catalogue/${RACING}/ignored`)).statusCode).toBe(
      200,
    );
    w.follows.set("u_member", new Set());
    const r = await post("member", `/${PILOTS}/follow`);
    expect(r.statusCode).toBe(404);
    expect(r.body).toContain("Not listed here");
    expect(w.follows.get("u_member")?.size).toBe(0);
  });

  it("a refusal that is not about signing in says so, never sends a signed-in person to sign in", async () => {
    w.follows.set("u_member", new Set());
    const r = await post("member", `/${RACING}/follow`, { origin: "https://elsewhere.example" });
    expect(r.statusCode).toBe(403);
    expect(r.headers.location).toBeUndefined();
    expect(r.body.replaceAll("&#39;", "'")).toContain("Couldn't do that");
    expect(w.follows.get("u_member")?.size).toBe(0);
    // A guest kept out by the info-page mode still goes to sign in.
    const closed = await w.call(null, "GET", "/", undefined, "closed.test");
    expect(closed.statusCode).toBe(303);
    expect(closed.headers.location).toMatch(/^\/admin\/sign-in\?next=/);
  });

  it("a guest who signs in from a game's page comes back to that game", async () => {
    const { page } = await get(null, `/${RACING}`);
    const card = page.slice(page.indexOf('class="games-signin"'));
    expect(card).toContain(`href="/admin/sign-in?next=${encodeURIComponent(`/games/${RACING}`)}"`);
  });

  it("while Notify can't say how the person hears it, no switches stand in for their choice", async () => {
    w.follows.set("u_member", new Set([DELVERS]));
    w.hearing.set("u_member", null);
    const { page } = await get("member", `/?followed=${DELVERS}`);
    expect(page).toContain("You follow Dungeon Delvers");
    expect(page).not.toContain(`action="/games/${DELVERS}/hearing"`);
    expect(page).toContain("How you hear it can't be shown right now");
  });

  it("an unknown static file is not found, while Games is on", async () => {
    const { status, page } = await get(null, "/static/nope.css");
    expect(status).toBe(404);
    expect(page).not.toContain("Games are not at this event");
  });

  it("a member's wiki link on the event's LAN says it opens there", async () => {
    w.hosts.set("wiki.lan.example.org", ["10.0.0.5"]);
    const cur = (await w.call("admin", "GET", "/api/games/wiki")).json<{ revision: number }>();
    await w.call("admin", "PUT", "/api/games/wiki", {
      revision: cur.revision,
      main_url: "http://wiki.lan.example.org/",
      pattern: "http://wiki.lan.example.org/wiki/{Game_Name}",
    });
    const { page } = await get("member", `/${RACING}`);
    expect(page).toContain('href="http://wiki.lan.example.org/wiki/Racing_League"');
    expect(page).toContain("Opens on the event's LAN");
  });
});
