/** The Games page's dialogs (#1266): Links and notes, Change art, Merge, and the Wiki panel. */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type pg from "pg";
import {
  ARENA,
  BLOCKS,
  DATABASE_URL,
  PAINTER,
  RACING,
  TRUNCATE,
  freshDatabase,
  picture,
  world,
} from "./helpers.js";
import type { World } from "./helpers.js";
import { location, open, post, text, upload } from "./page-helpers.js";

interface G {
  id: string;
  status: string;
  revision: number;
  merged_into?: string;
  store_links: { store: string; url: string }[];
  store_links_own: boolean;
  wiki: { url: string; source: string } | null;
  wiki_choice: string;
  has_note: boolean;
  art: { cover: { url: string } | null };
}

describe.skipIf(!DATABASE_URL)("the Games page's dialogs", () => {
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
    await w.counted("demo", [
      { application_id: "100000000000000001", name: "Racing League" },
      { application_id: "100000000000000004", name: "Tactical Arena" },
    ]);
  });

  const game = async (id: string) =>
    (await w.call("admin", "GET", `/api/games/catalogue/${id}`)).json<G>();
  const note = async (id: string) =>
    (await w.call("admin", "GET", `/api/games/catalogue/${id}/note`)).json<{ note: string }>().note;
  /** The revision a dialog's form carries: the one the person saw. */
  const seen = (body: string) => /name="revision" value="(\d+)"/.exec(body)?.[1] ?? "";
  const setWiki = () =>
    w.call("admin", "PUT", "/api/games/wiki", {
      revision: 0,
      main_url: "https://wiki.example.org/",
      example_url: "https://wiki.example.org/wiki/Racing_League",
      example_game_id: RACING,
    });

  describe("Links and notes", () => {
    it("shows the store link as automatic, the wiki line from the pattern and the note", async () => {
      await setWiki();
      await w.call("admin", "PUT", `/api/games/catalogue/${RACING}/note`, {
        note: "Server: racing.example.org",
      });
      const t = text(await open(w, "admin", `/crew/games/${RACING}`));
      expect(t).toContain("Links and notes");
      expect(t).toContain("Automatic");
      expect(t).toContain("From Discord's list (Steam)");
      expect(t).toContain("From the pattern");
      expect(t).toContain("wiki.example.org/wiki/Racing_League");
      expect(t).toContain("Server: racing.example.org");
      expect(t).toContain("Never on the screens");
    });

    it("offers the own address only with Change", async () => {
      await setWiki();
      const pattern = (await open(w, "admin", `/crew/games/${RACING}`)).body;
      // The field sits in the part games.css hides unless Change is picked.
      expect(pattern).toMatch(/<div class="gms-own">[\s\S]*?id="gms-wiki-url"/);
      expect(text(await open(w, "admin", `/crew/games/${RACING}`))).not.toContain("(with Change)");
    });

    it("saves a fixed store link, no wiki page and the note, each audited", async () => {
      await setWiki();
      const r = await post(w, "admin", `/crew/games/${RACING}`, {
        store_url: "https://store.steampowered.com/app/4242",
        wiki: "none",
        wiki_url: "",
        note: "Password: ask at the info desk",
      });
      expect(r.statusCode).toBe(303);
      expect(location(r)).not.toContain("error=");
      const g = await game(RACING);
      expect(g.store_links).toEqual([
        { store: "steam", url: "https://store.steampowered.com/app/4242" },
      ]);
      expect(g.store_links_own).toBe(true);
      expect(g.wiki_choice).toBe("none");
      expect(await note(RACING)).toBe("Password: ask at the info desk");
      const actions = w.audit.map((a) => a.action);
      expect(actions).toContain("games.note.saved");
      expect(actions.filter((a) => a === "games.game.changed").length).toBeGreaterThanOrEqual(2);
    });

    it("goes back to the automatic store link when the field is cleared", async () => {
      await w.call("admin", "PATCH", `/api/games/catalogue/${RACING}`, {
        revision: 1,
        store_links: [{ store: "other", url: "https://shop.example.org/racing" }],
      });
      await post(w, "admin", `/crew/games/${RACING}`, { store_url: "", wiki: "pattern", note: "" });
      expect((await game(RACING)).store_links_own).toBe(false);
    });

    it("an edited store link keeps the crew's other own links", async () => {
      const gog = { store: "gog", url: "https://www.gog.com/game/racing" };
      await w.call("admin", "PATCH", `/api/games/catalogue/${RACING}`, {
        revision: 1,
        store_links: [{ store: "other", url: "https://shop.example.org/racing" }, gog],
      });
      await post(w, "admin", `/crew/games/${RACING}`, {
        store_url: "https://store.steampowered.com/app/4242",
      });
      expect((await game(RACING)).store_links).toEqual([
        { store: "steam", url: "https://store.steampowered.com/app/4242" },
        gog,
      ]);
    });

    it("sets the crew's own wiki address and changes nothing it was not given", async () => {
      await setWiki();
      const before = w.audit.length;
      await post(w, "crew", `/crew/games/${RACING}`, {
        wiki: "own",
        wiki_url: "https://wiki.example.org/wiki/Racing",
        note: "",
      });
      const g = await game(RACING);
      expect(g.wiki).toMatchObject({ url: "https://wiki.example.org/wiki/Racing", source: "own" });
      // The crew has no right to the store link: it is shown, never sent.
      expect(w.audit.slice(before).map((a) => a.action)).toEqual(["games.game.changed"]);
    });

    it("shows the store link read only to the crew without the moderate right", async () => {
      const r = await open(w, "noter", `/crew/games/${RACING}`);
      expect(r.statusCode).toBe(200);
      expect(r.body).not.toMatch(/name="store_url"/);
      expect(r.body).toMatch(/name="note"/);
    });

    it("refuses a store link over a change made after the dialog opened", async () => {
      const dialog = await open(w, "admin", `/crew/games/${RACING}`);
      const revision = seen(dialog.body);
      expect(revision).toMatch(/^\d+$/);
      await w.call("admin", "PATCH", `/api/games/catalogue/${RACING}`, {
        revision: Number(revision),
        store_links: [{ store: "other", url: "https://shop.example.org/racing" }],
      });
      const r = await post(w, "admin", `/crew/games/${RACING}`, {
        revision,
        store_url: "https://store.steampowered.com/app/4242",
      });
      expect(location(r)).toMatch(new RegExp(`^/games/crew/games/${RACING}\\?error=`));
      expect(decodeURIComponent(location(r))).toContain("changed meanwhile");
      expect((await game(RACING)).store_links).toEqual([
        { store: "other", url: "https://shop.example.org/racing" },
      ]);
    });

    it("puts an API refusal on the dialog in words", async () => {
      const r = await post(w, "admin", `/crew/games/${RACING}`, {
        wiki: "own",
        wiki_url: "not an address",
        note: "",
      });
      expect(location(r)).toMatch(new RegExp(`^/games/crew/games/${RACING}\\?error=`));
    });
  });

  describe("Change art", () => {
    it("uploads the game's large picture", async () => {
      const ask = text(await open(w, "admin", `/crew/games/${RACING}/art`));
      expect(ask).toContain("Change art");
      const r = await upload(w, "admin", `/crew/games/${RACING}/art`, {
        name: "cover",
        type: "image/jpeg",
        data: await picture(1280, 720),
      });
      expect(r.statusCode).toBe(303);
      expect(location(r)).not.toContain("error=");
      expect((await game(RACING)).art.cover).not.toBeNull();
    });

    it("refuses a file that is not a picture, in words", async () => {
      const r = await upload(w, "admin", `/crew/games/${RACING}/art`, {
        name: "cover",
        type: "text/plain",
        data: Buffer.from("hello"),
      });
      expect(location(r)).toContain("error=");
    });

    it("refuses a picture over 2 MB in words, not an error page", async () => {
      const r = await upload(w, "admin", `/crew/games/${RACING}/art`, {
        name: "cover",
        type: "image/jpeg",
        data: Buffer.alloc(2 * 1024 * 1024 + 1, 1),
      });
      expect(r.statusCode).toBe(303);
      expect(decodeURIComponent(location(r))).toContain("A picture is at most 2 MB.");
      expect((await game(RACING)).art.cover).toBeNull();
    });

    it("asks for a picture file when the form is not an upload", async () => {
      const r = await post(w, "admin", `/crew/games/${RACING}/art`, { cover: "art" });
      expect(r.statusCode).toBe(303);
      const to = decodeURIComponent(location(r));
      expect(to).toContain("Pick a picture file to upload.");
      expect(to).not.toContain("2 MB");
    });
  });

  describe("Merge", () => {
    it("searches, reads what moves, and merges", async () => {
      const found = text(await open(w, "admin", `/crew/games/${ARENA}/merge?q=racing`));
      expect(found).toContain("Racing League");
      const confirm = text(await open(w, "admin", `/crew/games/${ARENA}/merge?into=${RACING}`));
      expect(confirm).toContain("can't be undone");
      const r = await post(w, "admin", `/crew/games/${ARENA}/merge`, { into: RACING });
      expect(r.statusCode).toBe(303);
      const g = await game(ARENA);
      expect(g.status).toBe("merged");
      expect(g.merged_into).toBe(RACING);
      expect(w.audit.map((a) => a.action)).toContain("games.game.merged");
    });

    it("refuses a merge over a change made after the dialog opened, on the dialog", async () => {
      const confirm = await open(w, "admin", `/crew/games/${ARENA}/merge?into=${RACING}`);
      const revision = seen(confirm.body);
      expect(revision).toMatch(/^\d+$/);
      await w.call("admin", "PATCH", `/api/games/catalogue/${ARENA}`, {
        revision: Number(revision),
        store_links: [{ store: "other", url: "https://shop.example.org/arena" }],
      });
      const r = await post(w, "admin", `/crew/games/${ARENA}/merge`, { into: RACING, revision });
      expect(location(r)).toContain("error=");
      expect((await game(ARENA)).status).toBe("active");
      const back = await open(w, "admin", location(r).replace(/^\/games/, ""));
      expect(back.statusCode).toBe(200);
      expect(text(back)).toContain("changed meanwhile");
      expect(text(back)).toContain("can't be undone");
    });

    it("returns to the dialog with the refusal when the target is no longer active", async () => {
      await w.call("admin", "PUT", `/api/games/catalogue/${RACING}/ignored`);
      const r = await post(w, "admin", `/crew/games/${ARENA}/merge`, { into: RACING });
      expect(location(r)).toContain("error=");
      const back = await open(w, "admin", location(r).replace(/^\/games/, ""));
      expect(back.statusCode).toBe(200);
      expect(text(back)).toContain("That did not work");
      expect(back.body).toMatch(/id="gms-merge-q"/);
      expect((await game(ARENA)).status).toBe("active");
    });

    it("never offers the game itself", async () => {
      const t = text(await open(w, "admin", `/crew/games/${RACING}/merge?q=racing`));
      expect(t).toContain("No other game matches");
    });
  });

  describe("game pictures (the art order's, #1264)", () => {
    const cover = async (id: string) =>
      upload(w, "admin", `/crew/games/${id}/art`, {
        name: "cover",
        type: "image/jpeg",
        data: await picture(1280, 720),
      });
    /** The pictures a part of the page draws: the art's file, the generated art, or a letter tile. */
    const pics = (part: string) =>
      [...part.matchAll(/<img class="gms-icon"[^>]*src="([^"]+)"|data-initial="(\w)"/g)].map((m) =>
        m[1] === undefined ? `letter ${m[2]}` : m[1].startsWith("data:") ? "generated" : "art",
      );
    const between = (body: string, from: string, to: string) =>
      body.slice(body.indexOf(from), to === "" ? undefined : body.indexOf(to));

    it("draws the art in Main games, Most played here, Ignored and the search, the generated art without", async () => {
      await cover(RACING);
      await cover(PAINTER);
      await w.call("admin", "PUT", "/api/games/featured", { game_ids: [RACING, BLOCKS] });
      await w.call("admin", "PUT", `/api/games/catalogue/${PAINTER}/ignored`);
      const body = (await open(w, "admin", "/crew?add_q=racing&ignore_q=racing")).body;
      const main = between(body, 'id="gms-main-title"', 'id="gms-played-title"');
      // The search's result, then the list: Racing League's art, Block Builders' generated art.
      expect(pics(main)).toEqual(["art", "art", "generated"]);
      const played = between(body, 'id="gms-played-title"', 'id="gms-ignored-title"');
      expect(pics(played).slice(0, 1)).toEqual(["art"]);
      const gone = between(body, 'id="gms-ignored-title"', 'id="gms-wiki"');
      // Pixel Painter, ignored, with its art; then the search's Racing League.
      expect(pics(gone)).toEqual(["art", "art"]);
    });
  });

  describe("the Wiki panel", () => {
    it("finds the pattern from an example page, audited", async () => {
      const r = await post(w, "admin", "/crew/wiki", {
        revision: "0",
        main_url: "https://wiki.example.org/",
        example_url: "https://wiki.example.org/wiki/Racing_League",
        example_game_id: RACING,
        pattern: "",
      });
      expect(location(r)).not.toContain("error=");
      expect(w.audit.map((a) => a.action)).toContain("games.wiki.changed");
      const t = text(await open(w, "admin", "/crew"));
      expect(t).toContain("Pattern found");
      expect(t).toContain("wiki.example.org/wiki/{Game_Name}");
      // The plan's green-bordered field, not a line of code.
      expect((await open(w, "admin", "/crew")).body).toMatch(
        /<output[^>]*class="gms-found"[^>]*>wiki\.example\.org\/wiki\/\{Game_Name\}<\/output>/,
      );
    });

    it("opens the advanced field when the example holds no name", async () => {
      const r = await post(w, "admin", "/crew/wiki", {
        revision: "0",
        main_url: "https://wiki.example.org/",
        example_url: "https://wiki.example.org/page?id=17",
        example_game_id: RACING,
        pattern: "",
      });
      expect(location(r)).toContain("error=");
      expect(location(r)).toContain("advanced=1");
      const page = await open(w, "admin", "/" + location(r).replace(/^\/games\//, ""));
      expect(page.body).toMatch(/<details[^>]*open[^>]*>\s*<summary[^>]*>Type it yourself/);
    });

    it("says when no wiki is set, and shows the LAN line", async () => {
      expect(text(await open(w, "admin", "/crew"))).toContain("No wiki yet");
      w.hosts.set("wiki.example.org", ["10.0.0.5"]);
      await setWiki();
      expect(text(await open(w, "admin", "/crew"))).toContain(
        "Your wiki is on the event's LAN: pages aren't checked",
      );
    });

    it("shows the panel with a notice in words when the wiki can't be read", async () => {
      await pool.query("ALTER TABLE games_event RENAME COLUMN wiki_revision TO wiki_revision_off");
      let r;
      try {
        r = await open(w, "admin", "/crew");
      } finally {
        await pool.query(
          "ALTER TABLE games_event RENAME COLUMN wiki_revision_off TO wiki_revision",
        );
      }
      expect(r.statusCode).toBe(200);
      expect(r.body).toMatch(/id="gms-wiki"/);
      expect(text(r)).toContain("The wiki setting can't be read right now");
    });

    it("is read only without the settings write right", async () => {
      await setWiki();
      const r = await open(w, "moderator", "/crew");
      expect(r.body).not.toMatch(/name="main_url"/);
    });
  });

  it("refuses a game that is on neither the event nor the list", async () => {
    const r = await open(w, "admin", "/crew/games/g_199999999999999999");
    expect(r.statusCode).toBe(404);
    expect(text(r)).toContain("Not found");
  });
});
