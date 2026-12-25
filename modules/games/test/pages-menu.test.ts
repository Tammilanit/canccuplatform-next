/** The hub's one menu on the Games pages (#1555): drawn by packages/ui's hubBar, Games marked; a
 * module switched off leaves it, and Organiser tools shows only for somebody with a right. */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type pg from "pg";
import { DATABASE_URL, PILOTS, TRUNCATE, freshDatabase, world } from "./helpers.js";
import type { World } from "./helpers.js";

/** What a visitor reads: the text, shown or drawn hidden, and the words a screen reader or a
 * tooltip says. Scripts and styles are not text. */
const visitorText = (doc: string) =>
  doc.replace(/<(script|style)\b[\s\S]*?<\/\1>|<!--[\s\S]*?-->/gi, " ").replace(/<[^>]+>/g, " ") +
  [...doc.matchAll(/\s(?:aria-label|title|alt|placeholder)="([^"]*)"/g)].map((m) => m[1]).join(" ");

describe.skipIf(!DATABASE_URL)("the hub's menu on the Games pages", () => {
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

  const page = async (who: string | null, url: string, host = "demo.test") =>
    (await w.call(who, "GET", url, undefined, host)).body;

  it("draws the menu once, Games marked, on the list and on a game's page", async () => {
    for (const url of ["/", `/${PILOTS}`]) {
      const doc = await page(null, url);
      expect(doc.match(/<header class="lanstage-hubhead">/g), url).toHaveLength(1);
      expect(doc, url).toContain('aria-current="page" data-hub="games"');
      expect(doc, url).toContain('href="/admin/sign-in?next=');
      expect(doc, url).not.toContain("games-hubbar");
      // A browser offers the shortcut from here too (#1582; contracts/theming.md, The manifest).
      expect(doc, url).toContain('<link rel="manifest" href="/theming/manifest.webmanifest" />');
    }
  });

  it("never calls the event's pages an app, to a guest or a member (#1582)", async () => {
    // A web page, not a mobile app: the hub offers a shortcut to it (Notify's test_shortcut_words).
    for (const who of [null, "member"])
      for (const url of ["/", `/${PILOTS}`])
        expect(visitorText(await page(who, url)), `${who} ${url}`).not.toMatch(/\bapps?\b/i);
  });

  it("leaves out each module that is off, on every page", async () => {
    for (const [host, entry] of [
      ["off.test", "games"],
      ["nofood.test", "food"],
      ["noplay.test", "play"],
    ] as const) {
      const docs = [await page(null, "/", host), await page(null, `/${PILOTS}`, host)];
      for (const doc of docs) {
        expect(doc, host).toContain('<header class="lanstage-hubhead">');
        expect(doc, host).not.toContain(`data-hub="${entry}"`);
      }
    }
    expect(await page(null, "/")).toContain('data-hub="food"');
  });

  it("shows Organiser tools to the crew, not to a guest or a member without rights", async () => {
    expect(await page("crew", "/")).toContain('data-hub="organiser"');
    expect(await page("member", "/")).toContain('data-hub="sign_out"');
    expect(await page("member", "/")).not.toContain('data-hub="organiser"');
    expect(await page(null, "/")).not.toContain('data-hub="organiser"');
  });
});
