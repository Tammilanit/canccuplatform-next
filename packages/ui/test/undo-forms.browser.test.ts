/// <reference lib="dom" />
/**
 * The undo bar on forms with one revision (#1603), as Moments' story builder (one form, its
 * removals as named buttons) and storyboards (a form per action, one shared revision) draw them.
 * A second removal or a save on the same form joins the waiting one in one request, with what was
 * typed meanwhile; a removal on another form goes at the revision the first one left; a refusal
 * the page draws again (`?error=`) is said in the bar.
 */
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import type { Page } from "playwright-core";
import { afterAll, describe, expect, it } from "vitest";
import { launch } from "./chromium.js";

const browser = await launch();
const script = readFileSync(new URL("../undo.js", import.meta.url), "utf8");

const remove = (name: string, text: string, id: string) =>
  `<li id="${id}">${text} <button name="${name}" value="yes" data-lanstage-undo data-undo-text="${text} removed" data-undo-hide="#${id}">Remove</button></li>`;
const reset = (key: string, revision: number) =>
  `<form id="reset-${key}" method="post" action="/presets/${key}/reset" data-lanstage-undo data-undo-text="Reset to default"><input type="hidden" name="revision" value="${String(revision)}"><button>Reset ${key}</button></form>`;

const page = (revision: number) => `<!doctype html><html><head><meta charset="utf-8"></head>
<body><main><h1>Story</h1>
<form id="story" method="post" action="/story/save"><input type="hidden" name="revision" value="${String(revision)}">
<input name="name" value="Doors"><ul>${remove("s1_remove", "Step 2", "step-1")}${remove("t0_remove", "Trigger", "trigger-0")}</ul>
<button id="save">Save</button></form>
${reset("a", revision)}${reset("b", revision)}</main><script>${script}</script></body></html>`;

/**
 * A page server as Moments' pages answer: a change at a stale revision is drawn again with its
 * refusal, a done one with `done`, each through a 303 (a fetch follows it, unlike route.fulfill).
 */
async function serve() {
  const site = { revision: 3, log: [] as string[] };
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (chunk: Buffer) => (body += chunk.toString()));
    req.on("end", () => {
      if (req.method === "GET") {
        res.writeHead(200, { "content-type": "text/html" });
        return void res.end(page(site.revision));
      }
      const stale = Number(new URLSearchParams(body).get("revision")) !== site.revision;
      if (!stale) site.revision += 1;
      site.log.push(`${req.url ?? ""} ${body} ${stale ? "stale" : "ok"}`);
      res.writeHead(303, { location: stale ? "/?error=Changed%20meanwhile." : "/?done=Saved." });
      res.end();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    site,
    server,
    url: `http://127.0.0.1:${String((server.address() as AddressInfo).port)}/`,
  };
}

const servers: { close(): unknown }[] = [];

async function open(): Promise<{ tab: Page; site: { revision: number; log: string[] } }> {
  if (browser === undefined) throw new Error("the suite runs only with a browser");
  const { site, server, url } = await serve();
  servers.push(server);
  const tab = await browser.newPage();
  await tab.clock.install();
  await tab.goto(url);
  return { tab, site };
}

const STORY = "/story/save revision=3&name=Doors+late";

describe.skipIf(browser === undefined)("undo bar on forms with one revision (#1603)", () => {
  afterAll(async () => {
    for (const s of servers) s.close();
    await browser?.close();
  });

  it("two removals and a Save on one form go as one request at its revision", async () => {
    const { tab, site } = await open();
    await tab.click("#step-1 button");
    await tab.click("#trigger-0 button");
    expect(await tab.locator("#step-1").isHidden()).toBe(true);
    await tab.fill('input[name="name"]', "Doors late");
    await tab.click("#save");
    await tab.waitForURL(/done=Saved/);
    expect(site.log).toEqual([`${STORY}&s1_remove=yes&t0_remove=yes ok`]);
  });

  it("when the time is up, the joined removals go once, with what was typed", async () => {
    const { tab, site } = await open();
    await tab.click("#step-1 button");
    await tab.click("#trigger-0 button");
    await tab.fill('input[name="name"]', "Doors late");
    await tab.clock.runFor(10500);
    await tab.waitForURL(/done=Saved/);
    expect(site.log).toEqual([`${STORY}&s1_remove=yes&t0_remove=yes ok`]);
  });

  it("Undo of the second removal brings back only it; the first still goes", async () => {
    const { tab, site } = await open();
    await tab.click("#step-1 button");
    await tab.click("#trigger-0 button");
    await tab.click(".lanstage-undo__button");
    await tab.waitForURL(/done=Saved/);
    expect(site.log).toEqual(["/story/save revision=3&name=Doors&s1_remove=yes ok"]);
  });

  it("a removal on another form goes at the revision the first one left", async () => {
    const { tab, site } = await open();
    await tab.click("#reset-a button");
    await tab.click("#reset-b button");
    await expect.poll(() => site.log).toEqual(["/presets/a/reset revision=3 ok"]);
    await tab.clock.runFor(10500);
    await tab.waitForURL(/done=Saved/);
    expect(site.log).toEqual(["/presets/a/reset revision=3 ok", "/presets/b/reset revision=4 ok"]);
  });

  it("a way back refused through a redirect with `error` is said, never Undone. (#1650)", async () => {
    const { tab, site } = await open();
    // As Games' ignore: the way back is a page route, which answers a refusal with a 303 to
    // its page carrying `error`; fetch follows it to a 200.
    await tab.evaluate(() => {
      const w = window as unknown as { lanstageUndo: { offer(o: object): void } };
      w.lanstageUndo.offer({ text: "Pixel Painter ignored", back: { url: "/games/g1/unignore" } });
    });
    await tab.click(".lanstage-undo__button");
    await expect
      .poll(() =>
        tab.locator(".lanstage-undo").getByText("Couldn't do that: Changed meanwhile.").count(),
      )
      .toBe(1);
    expect(await tab.getByText("Undone.").count()).toBe(0);
    expect(site.log).toEqual(["/games/g1/unignore  stale"]);
  });

  it("a refusal the page draws again is said in the bar and brings the thing back", async () => {
    const { tab, site } = await open();
    // Another person changed it first.
    site.revision = 9;
    await tab.click("#step-1 button");
    await tab.click("#reset-a button");
    await expect
      .poll(() =>
        tab.locator(".lanstage-undo").getByText("Couldn't do that: Changed meanwhile.").count(),
      )
      .toBe(1);
    expect(await tab.locator("#step-1").isVisible()).toBe(true);
    expect(site.log).toEqual(["/story/save revision=3&name=Doors&s1_remove=yes stale"]);
  });
});
