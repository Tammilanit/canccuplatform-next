// The hub's one menu on the player's pages (#1555): drawn by packages/ui's hubBar with Play marked,
// a module switched off left out, and Organiser tools only for somebody with a right.
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { DATABASE_URL, TRUNCATE, freshDatabase, world } from "./helpers.js";
import type { World } from "./helpers.js";

/** What a visitor reads: the text, shown or drawn hidden, and the words a screen reader or a
 * tooltip says. Scripts and styles are not text. */
const visitorText = (doc: string) =>
  doc.replace(/<(script|style)\b[\s\S]*?<\/\1>|<!--[\s\S]*?-->/gi, " ").replace(/<[^>]+>/g, " ") +
  [...doc.matchAll(/\s(?:aria-label|title|alt|placeholder)="([^"]*)"/g)].map((m) => m[1]).join(" ");

let pool: pg.Pool;
let w: World;

const page = async (who: string | null, url: string, host = "demo.test") =>
  (
    await w.app.inject({
      method: "GET",
      url,
      headers: { host, ...(who === null ? {} : { cookie: `lanstage_session=${who}` }) },
    })
  ).body;

describe.skipIf(!DATABASE_URL)("the hub's menu on the player's pages", () => {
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

  test("My sessions and the champions draw it once, Play marked, and no old bar", async () => {
    for (const url of ["/", "/champions"]) {
      const doc = await page("reader", url);
      expect(doc.match(/<header class="lanstage-hubhead">/g), url).toHaveLength(1);
      expect(doc, url).toContain('aria-current="page" data-hub="play"');
      expect(doc, url).not.toContain("trn-frame");
      // A browser offers the shortcut from here too (#1582; contracts/theming.md, The manifest).
      expect(doc, url).toContain('<link rel="manifest" href="/theming/manifest.webmanifest" />');
    }
    expect(await page(null, "/champions")).toContain(
      'href="/admin/sign-in?next=%2Ftournament%2Fchampions" data-hub="sign_in"',
    );
  });

  test("never calls the event's pages an app, to a guest or a player (#1582)", async () => {
    // A web page, not a mobile app: the hub offers a shortcut to it (Notify's test_shortcut_words).
    for (const [who, url] of [
      ["reader", "/"],
      ["reader", "/champions"],
      [null, "/champions"],
    ] as const)
      expect(visitorText(await page(who, url)), `${who} ${url}`).not.toMatch(/\bapps?\b/i);
  });

  test("leaves out each module that is off", async () => {
    for (const [host, entry] of [
      ["nogames.test", "games"],
      ["nofood.test", "food"],
    ] as const) {
      const doc = await page(null, "/champions", host);
      expect(doc, host).toContain('<header class="lanstage-hubhead">');
      expect(doc, host).not.toContain(`data-hub="${entry}"`);
    }
    expect(await page(null, "/champions")).toContain('data-hub="food"');
  });

  test("shows Organiser tools to the crew, not to a guest or a member without rights", async () => {
    expect(await page("mika", "/champions")).toContain('data-hub="organiser"');
    expect(await page("reader", "/champions")).toContain('data-hub="sign_out"');
    expect(await page("reader", "/champions")).not.toContain('data-hub="organiser"');
    expect(await page(null, "/champions")).not.toContain('data-hub="organiser"');
  });
});
