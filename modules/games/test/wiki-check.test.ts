/** The wiki check (contracts/games.md, The wiki check, LAN wikis), against a stub wiki. */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type pg from "pg";
import { withTenant } from "@lanstage/kit";
import { WIKI_GAP_MS, runWikiCheck } from "../src/wiki-check.js";
import { DATABASE_URL, PILOTS, RACING, TRUNCATE, freshDatabase, world } from "./helpers.js";
import type { World } from "./helpers.js";

interface G {
  id: string;
  wiki: { url: string; source: string; lan: boolean } | null;
}

const MAIN = "https://wiki.example.org/wiki/Main_Page";
const PAGE = (name: string) => `https://wiki.example.org/wiki/${name}`;

describe.skipIf(!DATABASE_URL)("the wiki check", () => {
  let pool: pg.Pool;
  let w: World;
  beforeAll(async () => {
    pool = await freshDatabase();
  });
  afterAll(async () => {
    await pool.end();
  });

  const setWiki = async (body: Record<string, unknown>, host = "demo.test") => {
    const cur = (await w.call("admin", "GET", "/api/games/wiki", undefined, host)).json<{
      revision: number;
    }>();
    const r = await w.call(
      "admin",
      "PUT",
      "/api/games/wiki",
      { revision: cur.revision, ...body },
      host,
    );
    expect(r.statusCode).toBe(200);
    return r.json<{ lan: boolean; lan_approved: boolean }>();
  };
  const check = (tenant = "demo") => withTenant(tenant, () => runWikiCheck(w.deps, tenant));
  // As a member reads it: a guest gets no wiki link (#1267).
  const wiki = async (id: string, host = "demo.test") =>
    (await w.call("member", "GET", `/api/games/catalogue/${id}`, undefined, host)).json<G>().wiki;

  beforeEach(async () => {
    await pool.query(`${TRUNCATE}, games_list`);
    await pool.query("UPDATE games_list_state SET version = 0");
    w = await world(pool);
    await w.refresh();
    for (const t of ["demo", "lan"]) {
      await w.counted(t, [
        { application_id: "100000000000000001", name: "Racing League" },
        { application_id: "100000000000000002", name: "Space Pilots" },
      ]);
    }
    await setWiki({ main_url: MAIN, pattern: PAGE("{Game_Name}") });
  });

  it("a 200 keeps the page; a 404 or a 410 falls back to the main page", async () => {
    w.pages.set(PAGE("Space_Pilots"), 404);
    await check();
    expect(await wiki(RACING)).toEqual({
      url: PAGE("Racing_League"),
      source: "pattern",
      lan: false,
    });
    expect(await wiki(PILOTS)).toEqual({ url: MAIN, source: "main", lan: false });
    w.pages.set(PAGE("Space_Pilots"), 410);
    w.pages.set(PAGE("Racing_League"), 410);
    w.now = new Date(w.now.getTime() + 25 * 3600_000);
    await check();
    expect((await wiki(RACING))?.source).toBe("main");
  });

  // The address asked is the URL's normalised form; the 404 must still reach the link shown.
  it("a 404 falls back on a query-style pattern and a name with an apostrophe", async () => {
    await pool.query(
      "UPDATE games_entries SET own_name = $1 WHERE id = $2 AND tenant_id = 'demo'",
      ["Tom's Rally", PILOTS],
    );
    await setWiki({
      main_url: MAIN,
      pattern: "https://wiki.example.org/index.php?title={Game_Name}",
    });
    w.pages.set("https://wiki.example.org/index.php?title=Tom%27s_Rally", 404);
    await check();
    expect(w.asked.map((a) => a.url)).toContain(
      "https://wiki.example.org/index.php?title=Tom%27s_Rally",
    );
    expect(await wiki(PILOTS)).toEqual({ url: MAIN, source: "main", lan: false });
    expect((await wiki(RACING))?.source).toBe("pattern");
  });

  it("a 404 falls back on a typed pattern with an upper-case host and :443", async () => {
    await setWiki({ main_url: MAIN, pattern: "https://WIKI.Example.org:443/wiki/{Game_Name}" });
    w.pages.set(PAGE("Space_Pilots"), 404);
    await check();
    expect(await wiki(PILOTS)).toEqual({ url: MAIN, source: "main", lan: false });
    expect((await wiki(RACING))?.source).toBe("pattern");
  });

  it("a 500, a timeout or a refused connection is unknown: the last result stays", async () => {
    w.pages.set(PAGE("Space_Pilots"), 404);
    await check();
    w.pages.set(PAGE("Space_Pilots"), 500);
    w.pages.set(PAGE("Racing_League"), null);
    w.now = new Date(w.now.getTime() + 25 * 3600_000);
    await check();
    expect((await wiki(PILOTS))?.source).toBe("main");
    // Never checked clearly: the generated link stays.
    expect((await wiki(RACING))?.source).toBe("pattern");
  });

  it("asks each page with a plain GET at the checked address, one page per gap", async () => {
    await check();
    expect(w.asked.map((a) => a.url).sort()).toEqual([PAGE("Racing_League"), PAGE("Space_Pilots")]);
    expect(w.asked.every((a) => a.address === "93.184.215.14")).toBe(true);
    expect(w.slept).toEqual([WIKI_GAP_MS]);
  });

  it("runs once a day, and again when the pattern changes", async () => {
    await check();
    await check();
    expect(w.asked).toHaveLength(2);
    await setWiki({ main_url: MAIN, pattern: "https://wiki.example.org/w/{Game_Name}" });
    await check();
    expect(w.asked).toHaveLength(4);
    w.now = new Date(w.now.getTime() + 25 * 3600_000);
    await check();
    expect(w.asked).toHaveLength(6);
  });

  it("a run over the page cap leaves the rest for the next day, oldest checked first", async () => {
    const day = async () => {
      await withTenant("demo", () => runWikiCheck(w.deps, "demo", 1));
      w.now = new Date(w.now.getTime() + 25 * 3600_000);
      return w.asked.splice(0).map((a) => a.url);
    };
    expect(await day()).toEqual([PAGE("Racing_League")]);
    expect(await day()).toEqual([PAGE("Space_Pilots")]);
    expect(await day()).toEqual([PAGE("Racing_League")]);
  });

  it("an overridden game and a game with no wiki page are not asked", async () => {
    await w.call("crew", "PUT", `/api/games/catalogue/${RACING}/wiki`, { none: true });
    await w.call("crew", "PUT", `/api/games/catalogue/${PILOTS}/wiki`, {
      url: "https://x.example.org/p",
    });
    await check();
    expect(w.asked).toEqual([]);
  });

  it("the guard refuses the platform's own hostnames, loopback and private names", async () => {
    await setWiki({ main_url: MAIN, pattern: "https://signin.example.test/{Game_Name}" });
    await check();
    w.hosts.set("wiki.example.org", ["127.0.0.1"]);
    await setWiki({ main_url: MAIN, pattern: PAGE("{Game_Name}") });
    await check();
    for (const ip of ["169.254.169.254", "100.100.1.1", "224.0.0.1", "fd7a:115c:a1e0::1"]) {
      w.hosts.set("wiki.example.org", [ip]);
      await setWiki({ main_url: MAIN, pattern: `${PAGE("{Game_Name}")}?v=${ip}` });
      await check();
    }
    expect(w.asked).toEqual([]);
  });

  it("a private address without approval is reported and never fetched", async () => {
    w.hosts.set("wiki.example.org", ["10.0.0.5"]);
    const s = await setWiki({ main_url: MAIN, pattern: `${PAGE("{Game_Name}")}?lan` });
    expect(s).toMatchObject({ lan: true, lan_approved: false });
    await check();
    expect(w.asked).toEqual([]);
    expect(await wiki(RACING)).toMatchObject({ source: "pattern", lan: true });
  });

  it("with the superadmin's approval of that exact hostname, the same GET runs at the LAN address", async () => {
    w.hosts.set("wiki.lan.example.org", ["10.0.0.5"]);
    const lanPage = (n: string) => `http://wiki.lan.example.org/wiki/${n}`;
    const s = await setWiki(
      { main_url: "http://wiki.lan.example.org/", pattern: lanPage("{Game_Name}") },
      "lan.test",
    );
    expect(s).toMatchObject({ lan: true, lan_approved: true });
    w.pages.set(lanPage("Space_Pilots"), 404);
    w.pages.set(lanPage("Racing_League"), 302);
    await check("lan");
    expect(w.asked.map((a) => a.address)).toEqual(["10.0.0.5", "10.0.0.5"]);
    expect((await wiki(PILOTS, "lan.test"))?.source).toBe("main");
    // A redirect is not followed, and not a clear 404: the page stays.
    expect(await wiki(RACING, "lan.test")).toMatchObject({ source: "pattern", lan: true });
    // Only the status is kept: nothing of a page's content is stored.
    const stored = await pool.query("SELECT * FROM games_entries WHERE tenant_id = 'lan'");
    expect(JSON.stringify(stored.rows)).not.toMatch(/<html|body/i);
  });

  it("the approval is for that exact hostname: another LAN name is not fetched", async () => {
    w.hosts.set("other.lan.example.org", ["10.0.0.6"]);
    await setWiki(
      { main_url: MAIN, pattern: "https://other.lan.example.org/{Game_Name}" },
      "lan.test",
    );
    await check("lan");
    expect(w.asked).toEqual([]);
  });

  it("a wiki that cannot be resolved is unknown: a never-checked game keeps its link", async () => {
    w.hosts.set("wiki.example.org", []);
    await setWiki({ main_url: MAIN, pattern: `${PAGE("{Game_Name}")}?gone` });
    await check();
    expect(w.asked).toEqual([]);
    expect((await wiki(RACING))?.source).toBe("pattern");
  });
});
