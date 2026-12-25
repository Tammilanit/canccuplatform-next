/// <reference lib="dom" />
/**
 * Now's script (#1557) in Chromium: the page reads itself again when it is shown. A 304 leaves the
 * page as it was and only moves the progress bar (its minute is no part of the tag); a changed
 * answer swaps the page, marks only the box whose words changed, keeps an opened Wi-Fi password
 * open with the focus on it, and brings More's states along; the alerts card and the bell's count,
 * which alerts.js set up (#1558), and the offer of the app app.js showed (#1559), stay as they
 * were. The page is Notify's `now-member` fixture under a small hub head, served by a small server here.
 */
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, describe, expect, it } from "vitest";
import { launch } from "./chromium.js";

const browser = await launch();
const NOTIFY = new URL("../../notify/", import.meta.url);
const NOW = await readFile(new URL("tests/fixtures/now-member.html", NOTIFY), "utf8");
const SCRIPT = await readFile(new URL("src/lanstage_notify/static/live.js", NOTIFY), "utf8");
const STARTS = Date.parse("2026-11-20T16:30:00+00:00"); // the fixture's item, 85 minutes long

const entry = (id: string, state?: string) =>
  `<a class="lanstage-hubmore__item" href="/${id}" data-hub="${id}"><span>${id}</span>${state === undefined ? "" : `<small class="lanstage-hubmore__state">${state}</small>`}</a>`; // prettier-ignore
const page = (main: string, food?: string, play?: string) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Now</title></head><body><header class="lanstage-hubhead"><a class="lanstage-hubbell" href="/notify/news" aria-label="News"></a><div class="lanstage-hubmore" id="lanstage-hubmore" popover>${entry("food", food)}${entry("play", play)}</div></header>${main}<script src="/notify/static/live.js" defer></script></body></html>`; // prettier-ignore

/** `/` answers the load, then each reread with the next of `rereads` (null: a 304). */
function serve(rereads: (string | null)[]): Promise<{ origin: string; close: () => void }> {
  let reads = 0;
  const server = createServer((req, res) => {
    if (req.url === "/notify/static/live.js") {
      res.writeHead(200, { "content-type": "text/javascript" });
      res.end(SCRIPT);
      return;
    }
    if (req.url !== "/") {
      res.writeHead(404);
      res.end();
      return;
    }
    const body = reads === 0 ? page(NOW, "Order open") : rereads[reads - 1];
    reads += 1;
    if (body === null || body === undefined) {
      res.writeHead(304);
      res.end();
      return;
    }
    res.writeHead(200, { "content-type": "text/html; charset=utf-8", etag: `W/"${reads}"` });
    res.end(body);
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address() as AddressInfo;
      resolve({ origin: `http://127.0.0.1:${port}`, close: () => server.close() });
    });
  });
}

const reread = () => document.dispatchEvent(new Event("visibilitychange"));

describe.skipIf(browser === undefined)("Now read again", () => {
  afterAll(async () => {
    await browser?.close();
  });

  it("a 304 keeps the page and moves only the progress bar", async () => {
    if (browser === undefined) throw new Error("the suite runs only with a browser");
    const site = await serve([null]);
    const tab = await browser.newPage({ viewport: { width: 390, height: 844 } });
    try {
      await tab.clock.setFixedTime(STARTS + 40 * 60_000);
      await tab.goto(site.origin, { waitUntil: "load" });
      await tab.evaluate(() => {
        (document.querySelector("main") as HTMLElement & { kept?: boolean }).kept = true;
      });
      await tab.evaluate(reread);
      const bar = tab.locator("progress.lanstage-now__progress");
      await expect.poll(() => bar.getAttribute("aria-label")).toBe("40 of 85 minutes");
      expect(await bar.evaluate((b: HTMLProgressElement) => b.value)).toBe(40);
      const kept = await tab.evaluate(
        () => (document.querySelector("main") as HTMLElement & { kept?: boolean }).kept,
      );
      expect(kept).toBe(true);
      expect(await tab.locator(".lanstage-now__box--changed").count()).toBe(0);
    } finally {
      await tab.close();
      site.close();
    }
  });

  it("a changed answer marks only its box, keeps the password open and More's states follow", async () => {
    if (browser === undefined) throw new Error("the suite runs only with a browser");
    const changed = page(
      NOW.replace("Pizza is here!", "Semis start now"),
      undefined,
      "Match 18:40",
    );
    const site = await serve([changed]);
    const tab = await browser.newPage({ viewport: { width: 390, height: 844 } });
    try {
      await tab.goto(site.origin, { waitUntil: "load" });
      await tab.locator(".lanstage-now__reveal summary").click();
      await tab.evaluate(reread);
      await tab.getByText("Semis start now").waitFor({ timeout: 5000 });
      const marked = await tab
        .locator(".lanstage-now__box--changed")
        .evaluateAll((boxes) => boxes.map((b) => (b as HTMLElement).dataset.box));
      expect(marked).toEqual(["message"]);
      expect(await tab.locator(".lanstage-now__reveal").evaluate((d: HTMLDetailsElement) => d.open)).toBe(true); // prettier-ignore
      expect(await tab.evaluate(() => document.activeElement?.textContent)).toBe("Password: tap to show"); // prettier-ignore
      expect(await tab.locator('[data-hub="food"] .lanstage-hubmore__state').count()).toBe(0);
      expect(await tab.locator('[data-hub="play"] .lanstage-hubmore__state').textContent()).toBe("Match 18:40"); // prettier-ignore
    } finally {
      await tab.close();
      site.close();
    }
  });

  it("a changed answer keeps the alerts card and the bell's count as alerts.js left them", async () => {
    if (browser === undefined) throw new Error("the suite runs only with a browser");
    const site = await serve([page(NOW.replace("Pizza is here!", "Semis start now"))]);
    const tab = await browser.newPage({ viewport: { width: 390, height: 844 } });
    try {
      await tab.goto(site.origin, { waitUntil: "load" });
      // What alerts.js does on a load: shows the card in the state that fits and counts the news.
      await tab.evaluate(() => {
        const card = document.querySelector("[data-alerts]") as HTMLElement & { set?: boolean };
        card.hidden = false;
        card.set = true;
        const badge = document.createElement("span");
        badge.className = "lanstage-hubbell__count";
        badge.textContent = "2";
        document.querySelector(".lanstage-hubbell")?.append(badge);
      });
      await tab.evaluate(reread);
      await tab.getByText("Semis start now").waitFor({ timeout: 5000 });
      const card = await tab.evaluate(() => {
        const found = document.querySelectorAll("[data-alerts]");
        const el = found[0] as HTMLElement & { set?: boolean };
        return { count: found.length, set: el.set, hidden: el.hidden };
      });
      expect(card).toEqual({ count: 1, set: true, hidden: false });
      expect(await tab.locator(".lanstage-hubbell__count").textContent()).toBe("2");
    } finally {
      await tab.close();
      site.close();
    }
  });

  it("a changed answer keeps the offer of the app as app.js showed it (#1559)", async () => {
    if (browser === undefined) throw new Error("the suite runs only with a browser");
    const site = await serve([page(NOW.replace("Pizza is here!", "Semis start now"))]);
    const tab = await browser.newPage({ viewport: { width: 390, height: 844 } });
    try {
      await tab.goto(site.origin, { waitUntil: "load" });
      // What app.js does on a second visit: shows the offer, its buttons listened to.
      await tab.evaluate(() => {
        const offer = document.querySelector("[data-app-offer]") as HTMLElement & { set?: boolean };
        offer.hidden = false;
        offer.set = true;
      });
      await tab.evaluate(reread);
      await tab.getByText("Semis start now").waitFor({ timeout: 5000 });
      const offer = await tab.evaluate(() => {
        const found = document.querySelectorAll("[data-app-offer]");
        const el = found[0] as HTMLElement & { set?: boolean };
        return { count: found.length, set: el.set, hidden: el.hidden };
      });
      expect(offer).toEqual({ count: 1, set: true, hidden: false });
    } finally {
      await tab.close();
      site.close();
    }
  });
});
