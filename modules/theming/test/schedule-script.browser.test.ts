/// <reference lib="dom" />
/**
 * Schedule's script (#1556, #1573) in Chromium at 1280 px, where the list and an item stand side by
 * side: a star in the pane that is not the page's own posts once and updates in place. The post
 * answers with a redirect to where the star was tapped (the list, from an item's page), so the
 * script reads the page it is on again rather than posting the form a second time and leaving.
 * The pages are Notify's fixtures, served from a fake origin.
 */
import { readFile } from "node:fs/promises";
import type { Route } from "playwright-core";
import { afterAll, describe, expect, it } from "vitest";
import { launch } from "./chromium.js";

const browser = await launch();
const NOTIFY = new URL("../../notify/", import.meta.url);
const ORIGIN = "http://schedule.test";
const fixture = (name: string) => readFile(new URL(`tests/fixtures/${name}.html`, NOTIFY), "utf8");
const SCRIPT = await readFile(new URL("src/lanstage_notify/static/schedule.js", NOTIFY), "utf8");
const ITEM = await fixture("schedule-item");
const LIST = await fixture("schedule-list");
const doc = (main: string) =>
  `<!doctype html><html lang="en"><head><title>Schedule</title></head><body>${main}<script src="/notify/static/schedule.js" defer></script></body></html>`; // prettier-ignore

describe.skipIf(browser === undefined)("Schedule's star in place", () => {
  afterAll(async () => {
    await browser?.close();
  });

  it("posts a star of the list beside an item once and stays on the item", async () => {
    if (browser === undefined) throw new Error("the suite runs only with a browser");
    const tab = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    const posts: string[] = [];
    let itemReads = 0;
    await tab.route(`${ORIGIN}/**`, async (route: Route) => {
      const req = route.request();
      const url = new URL(req.url());
      const html = (body: string) =>
        route.fulfill({ status: 200, contentType: "text/html", headers: { etag: `W/"${itemReads}"` }, body }); // prettier-ignore
      if (req.method() === "POST") {
        posts.push(url.pathname);
        const back = new URLSearchParams(req.postData() ?? "").get("back") ?? "";
        return route.fulfill({ status: 303, headers: { location: back } });
      }
      if (url.pathname === "/notify/static/schedule.js")
        return route.fulfill({ status: 200, contentType: "text/javascript", body: SCRIPT });
      if (url.pathname === "/notify/schedule/it_semis") {
        itemReads += 1;
        // After the post, the page's answer shows the star as the server now has it.
        return html(doc(itemReads === 1 ? ITEM : ITEM.replace("Movie night", "Movie night, read again"))); // prettier-ignore
      }
      if (url.pathname === "/notify/schedule") return html(doc(LIST));
      return route.fulfill({ status: 404, body: "" });
    });
    try {
      await tab.goto(`${ORIGIN}/notify/schedule/it_semis`);
      const star = tab.locator('form[action="/notify/schedule/it_movie/follow"] button');
      await star.waitFor();
      await tab.waitForFunction(() => document.readyState === "complete");
      await star.click();
      await tab.getByText("Movie night, read again").waitFor({ timeout: 5000 });
      expect(posts).toEqual(["/notify/schedule/it_movie/follow"]);
      expect(new URL(tab.url()).pathname).toBe("/notify/schedule/it_semis");
    } finally {
      await tab.close();
    }
  });
});
