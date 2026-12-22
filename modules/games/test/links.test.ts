/** Store links, game notes and the wiki link (contracts/games.md, Links and notes, The wiki link). */
import { readFile } from "node:fs/promises";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type pg from "pg";
import { withTenant } from "@lanstage/kit";
import type { Event } from "@lanstage/kit";
import { handleTenantEvent } from "../src/consumer.js";
import { derivePattern, wikiName } from "../src/wiki.js";
import {
  BLOCKS,
  DATABASE_URL,
  PILOTS,
  RACING,
  STAND_IN,
  TRUNCATE,
  freshDatabase,
  world,
} from "./helpers.js";
import type { World } from "./helpers.js";

interface Link {
  store: string;
  url: string;
}
interface G {
  id: string;
  name: string;
  revision: number;
  store_links: Link[];
  store_links_own: boolean;
  wiki: { url: string; source: string; lan: boolean } | null;
  wiki_choice: string;
  has_note: boolean;
}

/** The stand-in with a game on Xbox, Google Play and Epic besides Steam. */
async function richList(): Promise<unknown> {
  const list = JSON.parse(await readFile(STAND_IN, "utf8")) as Record<string, unknown>[];
  const racing = list.find((g) => g.id === "100000000000000001") as Record<string, unknown>;
  racing.third_party_skus = [
    { distributor: "steam", id: "1000001", sku: "1000001" },
    { distributor: "xbox", id: "9NBLGGH4R315" },
    { distributor: "xbox", id: "9PDV8FKWP3B4" },
    { distributor: "google_play", id: "com.example.racingleague" },
    { distributor: "epic", id: "CARNATION" },
    { distributor: "battlenet", id: "RL" },
  ];
  return list;
}

describe.skipIf(!DATABASE_URL)("links and notes", () => {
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
    await w.refresh(richList);
    await w.counted("demo", [
      { application_id: "100000000000000001", name: "Racing League" },
      { application_id: "100000000000000002", name: "Space Pilots" },
      { application_id: "100000000000000003", name: "Block Builders" },
    ]);
  });

  const game = async (id: string, who: string | null = "admin", host = "demo.test") =>
    (await w.call(who, "GET", `/api/games/catalogue/${id}`, undefined, host)).json<G>();

  describe("store links", () => {
    it("Steam from the sku, then Xbox and Google Play; Epic and the rest are not built", async () => {
      const g = await game(RACING);
      expect(g.store_links).toEqual([
        { store: "steam", url: "https://store.steampowered.com/app/1000001" },
        { store: "xbox", url: "https://www.xbox.com/games/store/x/9NBLGGH4R315" },
        {
          store: "google_play",
          url: "https://play.google.com/store/apps/details?id=com.example.racingleague",
        },
      ]);
      expect(g.store_links_own).toBe(false);
      expect((await game(BLOCKS)).store_links).toEqual([]);
    });

    it("a search result carries the list's links too", async () => {
      const page = (await w.call(null, "GET", "/api/games/catalogue?q=racing")).json<{
        games: G[];
      }>();
      expect(page.games[0]?.store_links[0]?.url).toBe("https://store.steampowered.com/app/1000001");
    });

    it("the organiser's links replace the list's, audited; null brings the list's back", async () => {
      const before = await game(RACING);
      const own = [{ store: "other", url: "https://shop.example.org/racing" }];
      const r = await w.call("moderator", "PATCH", `/api/games/catalogue/${RACING}`, {
        revision: before.revision,
        store_links: own,
      });
      expect(r.statusCode).toBe(200);
      expect(r.json<G>().store_links).toEqual(own);
      expect(r.json<G>().store_links_own).toBe(true);
      expect(w.audit.at(-1)?.changes?.store_links?.new).toEqual(own);
      const back = await w.call("moderator", "PATCH", `/api/games/catalogue/${RACING}`, {
        revision: r.json<G>().revision,
        store_links: null,
      });
      expect(back.json<G>().store_links[0]?.store).toBe("steam");
    });

    it("refuses a link that is not https and a store not named", async () => {
      const { revision } = await game(RACING);
      for (const store_links of [
        [{ store: "steam", url: "http://store.example.org/a" }],
        [{ store: "shop", url: "https://store.example.org/a" }],
      ]) {
        const r = await w.call("moderator", "PATCH", `/api/games/catalogue/${RACING}`, {
          revision,
          store_links,
        });
        expect(r.statusCode).toBe(400);
      }
    });
  });

  describe("notes", () => {
    const NOTE = "Server **10.0.0.5**, password `hunter2`";
    const save = (who: string, note: string, id = RACING) =>
      w.call(who, "PUT", `/api/games/catalogue/${id}/note`, { note });

    it("the crew saves a note; a signed-in member of the event reads it", async () => {
      const r = await save("crew", NOTE);
      expect(r.statusCode).toBe(200);
      const read = await w.call("member", "GET", `/api/games/catalogue/${RACING}/note`);
      expect(read.statusCode).toBe(200);
      expect(read.json()).toMatchObject({ game_id: RACING, note: NOTE });
      expect((await game(RACING, null)).has_note).toBe(true);
    });

    it("a guest, an unsigned read and a member of another event get no note", async () => {
      await save("crew", NOTE);
      const guest = await w.call(null, "GET", `/api/games/catalogue/${RACING}/note`);
      expect(guest.statusCode).toBe(401);
      expect(guest.body).not.toContain("hunter2");
      const other = await w.call("other", "GET", `/api/games/catalogue/${RACING}/note`);
      expect(other.statusCode).toBe(403);
      expect(other.json<{ error: { code: string } }>().error.code).toBe("not_a_member");
      // Another event's hostname never shows this event's note.
      const elsewhere = await w.call(
        "member",
        "GET",
        `/api/games/catalogue/${RACING}/note`,
        undefined,
        "two.test",
      );
      expect(elsewhere.body).not.toContain("hunter2");
    });

    it("no games.* event and no catalogue read carries the text; each save is audited", async () => {
      await save("crew", NOTE);
      await save("admin", "");
      await save("crew", NOTE);
      const events = w.events();
      expect(JSON.stringify(events)).not.toContain("hunter2");
      const changed = events.filter((e) => e.type === "games.game.changed").at(-1);
      expect(changed?.data.changed).toEqual(["note"]);
      expect((changed?.data.game as G).has_note).toBe(true);
      const list = await w.call("admin", "GET", "/api/games/catalogue?include_hidden=true");
      expect(list.body).not.toContain("hunter2");
      const notes = w.audit.filter((a) => a.action === "games.note.saved");
      expect(notes).toHaveLength(3);
      expect(JSON.stringify(notes)).not.toContain("hunter2");
      expect(notes.map((a) => a.actor_user_id)).toEqual(["u_crew", "u_admin", "u_crew"]);
    });

    it("needs games.notes.write; a note is at most 4000 characters", async () => {
      expect((await save("member", NOTE)).statusCode).toBe(403);
      expect((await save("moderator", NOTE)).statusCode).toBe(403);
      expect((await save("crew", "x".repeat(4001))).statusCode).toBe(400);
      expect((await save("crew", "x".repeat(4000))).statusCode).toBe(200);
    });

    it("an archived event's notes are read-only", async () => {
      const r = await w.call(
        "crew",
        "PUT",
        `/api/games/catalogue/${RACING}/note`,
        { note: "x" },
        "archived.test",
      );
      expect(r.statusCode).toBe(409);
    });
  });

  describe("the wiki link", () => {
    it("writes a name in wiki style and finds it in an example page", () => {
      expect(wikiName("racing league: 2 – Turbo")).toBe(
        `Racing_league${encodeURIComponent(":")}_2_${encodeURIComponent("–")}_Turbo`,
      );
      expect(wikiName("über Kart")).toBe(`${encodeURIComponent("Ü")}ber_Kart`);
      expect(derivePattern("https://wiki.example.org/wiki/Racing_League", "Racing League")).toBe(
        "https://wiki.example.org/wiki/{Game_Name}",
      );
      expect(
        derivePattern("https://wiki.example.org/index.php?title=Space_Pilots&x=1", "Space Pilots"),
      ).toBe("https://wiki.example.org/index.php?title={Game_Name}&x=1");
      expect(derivePattern("https://wiki.example.org/wiki/Main_Page", "Racing League")).toBeNull();
    });

    it("finds a pattern only when its link for the example game is the example page", () => {
      // The links are always written `_` and capitalised: another form would never be found.
      expect(
        derivePattern("https://wiki.example.org/games/counter-strike-2", "Counter-Strike 2"),
      ).toBeNull();
      expect(
        derivePattern(
          "https://wiki.example.org/index.php?title=Space%20Pilots&x=1",
          "Space Pilots",
        ),
      ).toBeNull();
      expect(derivePattern("https://wiki.example.org/wiki/racing_league", "Racing League")).toBe(
        null,
      );
    });

    it("puts the name where the example page has it, not inside an earlier part", () => {
      expect(derivePattern("https://wiki.example.org/trusted/Rust", "Rust")).toBe(
        "https://wiki.example.org/trusted/{Game_Name}",
      );
      expect(derivePattern("https://wiki.example.org/Rust_wiki/Rust", "Rust")).toBe(
        "https://wiki.example.org/Rust_wiki/{Game_Name}",
      );
      expect(derivePattern("https://wiki.example.org/Rust/index.php?title=Rust", "Rust")).toBe(
        "https://wiki.example.org/Rust/index.php?title={Game_Name}",
      );
    });

    it("a name a path writes as nothing (`.`, `..`) is looked for only where it stands", () => {
      for (const name of [".", ".."]) {
        expect(derivePattern(`https://wiki.example.org/wiki/${name}`, name)).toBeNull();
        expect(derivePattern(`https://wiki.example.org/index.php?title=${name}`, name)).toBe(
          "https://wiki.example.org/index.php?title={Game_Name}",
        );
      }
    });

    const setWiki = async (body: Record<string, unknown>, who = "admin") => {
      const cur = (await w.call("admin", "GET", "/api/games/wiki")).json<{ revision: number }>();
      return w.call(who, "PUT", "/api/games/wiki", { revision: cur.revision, ...body });
    };

    it("the pattern from an example page gives each game its page", async () => {
      const r = await setWiki({
        main_url: "https://wiki.example.org/wiki/Main_Page",
        example_url: "https://wiki.example.org/wiki/Racing_League",
        example_game_id: RACING,
      });
      expect(r.statusCode).toBe(200);
      expect(r.json()).toMatchObject({
        pattern: "https://wiki.example.org/wiki/{Game_Name}",
        pattern_typed: false,
        lan: false,
      });
      expect((await game(PILOTS, "member")).wiki).toEqual({
        url: "https://wiki.example.org/wiki/Space_Pilots",
        source: "pattern",
        lan: false,
      });
      expect(w.audit.at(-1)?.action).toBe("games.wiki.changed");
    });

    it("a name not found in the example needs a typed pattern", async () => {
      const r = await setWiki({
        main_url: "https://wiki.example.org/",
        example_url: "https://wiki.example.org/wiki/Something_Else",
        example_game_id: RACING,
      });
      expect(r.statusCode).toBe(422);
      expect(r.json<{ error: { code: string } }>().error.code).toBe("pattern_not_found");
      const typed = await setWiki({
        main_url: "https://wiki.example.org/",
        pattern: "https://wiki.example.org/games/{Game_Name}.html",
      });
      expect(typed.json()).toMatchObject({ pattern_typed: true });
      expect((await game(BLOCKS, "member")).wiki?.url).toBe(
        "https://wiki.example.org/games/Block_Builders.html",
      );
      const bad = await setWiki({ pattern: "https://wiki.example.org/games/" });
      expect(bad.statusCode).toBe(400);
    });

    it("no pattern, or no wiki page: the main page; no main page: no link", async () => {
      expect((await game(RACING, "member")).wiki).toBeNull();
      await setWiki({ main_url: "https://wiki.example.org/wiki/Main_Page" });
      expect((await game(RACING, "member")).wiki).toEqual({
        url: "https://wiki.example.org/wiki/Main_Page",
        source: "main",
        lan: false,
      });
      await setWiki({
        main_url: "https://wiki.example.org/wiki/Main_Page",
        pattern: "https://wiki.example.org/wiki/{Game_Name}",
      });
      const none = await w.call("crew", "PUT", `/api/games/catalogue/${RACING}/wiki`, {
        none: true,
      });
      expect(none.statusCode).toBe(200);
      expect(none.json<G>()).toMatchObject({
        wiki_choice: "none",
        wiki: { url: "https://wiki.example.org/wiki/Main_Page", source: "main" },
      });
      await setWiki({ main_url: null, pattern: "https://wiki.example.org/wiki/{Game_Name}" });
      expect((await game(RACING, "member")).wiki).toBeNull();
      expect((await game(PILOTS, "member")).wiki?.source).toBe("pattern");
    });

    it("the crew replaces a game's link, and takes the change back", async () => {
      await setWiki({ pattern: "https://wiki.example.org/wiki/{Game_Name}" });
      const own = await w.call("crew", "PUT", `/api/games/catalogue/${PILOTS}/wiki`, {
        url: "https://other.example.org/pilots",
      });
      expect(own.json<G>()).toMatchObject({
        wiki_choice: "own",
        wiki: { url: "https://other.example.org/pilots", source: "own" },
      });
      expect(w.audit.at(-1)).toMatchObject({
        action: "games.game.changed",
        target: { id: PILOTS },
      });
      const back = await w.call("crew", "DELETE", `/api/games/catalogue/${PILOTS}/wiki`);
      expect(back.json<G>().wiki_choice).toBe("pattern");
      expect(
        (await w.call("member", "PUT", `/api/games/catalogue/${PILOTS}/wiki`, { none: true }))
          .statusCode,
      ).toBe(403);
    });

    it("the setting is read and written under the settings rights", async () => {
      expect((await w.call("crew", "GET", "/api/games/wiki")).statusCode).toBe(403);
      expect((await setWiki({ main_url: "https://wiki.example.org/" }, "crew")).statusCode).toBe(
        403,
      );
      expect((await setWiki({ main_url: "ftp://wiki.example.org/" })).statusCode).toBe(400);
    });

    it("a wiki on the event's LAN is said so, on the setting and on each link", async () => {
      w.hosts.set("wiki.lan.example.org", ["10.0.0.5"]);
      const r = await setWiki({
        main_url: "http://wiki.lan.example.org/",
        pattern: "http://wiki.lan.example.org/wiki/{Game_Name}",
      });
      expect(r.json()).toMatchObject({ lan: true, lan_approved: false });
      expect((await game(RACING, "member")).wiki?.lan).toBe(true);
    });
  });

  it("the clone copies the links, the notes, the wiki setting and the overrides", async () => {
    await w.call("crew", "PUT", `/api/games/catalogue/${RACING}/note`, { note: "Bring a pad" });
    const { revision } = await game(RACING);
    await w.call("moderator", "PATCH", `/api/games/catalogue/${RACING}`, {
      revision,
      store_links: [{ store: "other", url: "https://shop.example.org/racing" }],
    });
    const cur = (await w.call("admin", "GET", "/api/games/wiki")).json<{ revision: number }>();
    await w.call("admin", "PUT", "/api/games/wiki", {
      revision: cur.revision,
      main_url: "https://wiki.example.org/",
      pattern: "https://wiki.example.org/wiki/{Game_Name}",
    });
    await w.call("crew", "PUT", `/api/games/catalogue/${PILOTS}/wiki`, { none: true });
    const e = {
      id: "c1",
      type: "tenants.tenant.cloned",
      source: "tenants",
      tenant: "two",
      data: { source_tenant_id: "demo" },
    } as unknown as Event;
    await withTenant("two", () => handleTenantEvent(w.deps, e));
    const racing = await game(RACING, "admin", "two.test");
    expect(racing.store_links).toEqual([
      { store: "other", url: "https://shop.example.org/racing" },
    ]);
    expect(racing.has_note).toBe(true);
    const note = await w.call(
      "member",
      "GET",
      `/api/games/catalogue/${RACING}/note`,
      undefined,
      "two.test",
    );
    expect(note.json()).toMatchObject({ note: "Bring a pad" });
    expect((await game(PILOTS, "admin", "two.test")).wiki_choice).toBe("none");
    expect((await game(BLOCKS, "admin", "two.test")).wiki?.url).toBe(
      "https://wiki.example.org/wiki/Block_Builders",
    );
    const setting = await w.call("admin", "GET", "/api/games/wiki", undefined, "two.test");
    expect(setting.json()).toMatchObject({ main_url: "https://wiki.example.org/" });
  });
});
