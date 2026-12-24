/// <reference lib="dom" />
/**
 * Schedule's script (#1556, #1573) in Chromium at 1280 px, where the list and an item stand side by
 * side: a star in the pane that is not the page's own posts once and updates in place. The post
 * answers with a redirect to where the star was tapped (the list, from an item's page), so the
 * script reads the page it is on again rather than posting the form a second time and leaving.
 * The pages are Notify's fixtures, served by a small server here: a redirect a route of the browser
 * fulfils is not followed by fetch.
 */
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, describe, expect, it } from "vitest";
import { launch } from "./chromium.js";

const browser = await launch();
const NOTIFY = new URL("../../notify/", import.meta.url);
const fixture = (name: string) => readFile(new URL(`tests/fixtures/${name}.html`, NOTIFY), "utf8");
const SCRIPT = await readFile(new URL("src/lanstage_notify/static/schedule.js", NOTIFY), "utf8");
const ITEM = await fixture("schedule-item");
const LIST = await fixture("schedule-list");
const doc = (main: string) =>
  `<!doctype html><html lang="en"><head><title>Schedule</title></head><body>${main}<script src="/notify/static/schedule.js" defer></script></body></html>`; // prettier-ignore

/** The schedule's paths as Notify answers them; the star's post redirects to its `back`. */
function serve(posts: string[]): Promise<{ origin: string; close: () => void }> {
  let itemReads = 0;
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    const html = (body: string) => {
      res.writeHead(200, { "content-type": "text/html", etag: `W/"${itemReads}"` });
      res.end(body);
    };
    if (req.method === "POST") {
      posts.push(url.pathname);
      let data = "";
      req.on("data", (chunk: Buffer) => {
        data += chunk.toString();
      });
      req.on("end", () => {
        res.writeHead(303, { location: new URLSearchParams(data).get("back") ?? "/" });
        res.end();
      });
      return;
    }
    if (url.pathname === "/notify/static/schedule.js") {
      res.writeHead(200, { "content-type": "text/javascript" });
      res.end(SCRIPT);
    } else if (url.pathname === "/notify/schedule/it_semis") {
      itemReads += 1;
      // After the post, the page's answer shows the star as the server now has it.
      html(doc(itemReads === 1 ? ITEM : ITEM.replace("Movie night", "Movie night, read again")));
    } else if (url.pathname === "/notify/schedule") {
      html(doc(LIST));
    } else {
      res.writeHead(404);
      res.end();
    }
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address() as AddressInfo;
      resolve({ origin: `http://127.0.0.1:${port}`, close: () => server.close() });
    });
  });
}

describe.skipIf(browser === undefined)("Schedule's star in place", () => {
  afterAll(async () => {
    await browser?.close();
  });

  it("posts a star of the list beside an item once and stays on the item", async () => {
    if (browser === undefined) throw new Error("the suite runs only with a browser");
    const posts: string[] = [];
    const site = await serve(posts);
    const tab = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    try {
      await tab.goto(`${site.origin}/notify/schedule/it_semis`, { waitUntil: "load" });
      await tab.locator('form[action="/notify/schedule/it_movie/follow"] button').click();
      await tab.getByText("Movie night, read again").waitFor({ timeout: 5000 });
      expect(posts).toEqual(["/notify/schedule/it_movie/follow"]);
      expect(new URL(tab.url()).pathname).toBe("/notify/schedule/it_semis");
    } finally {
      await tab.close();
      site.close();
    }
  });
});
