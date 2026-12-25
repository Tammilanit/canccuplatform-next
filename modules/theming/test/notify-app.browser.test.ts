/// <reference lib="dom" />
/**
 * Notify's app.js and privacy.js (#1559; U5 A, E3 A, E15 A, U12 A of the App track's plan) in
 * Chromium, on the parts as Notify draws them (tests/fixtures/app-*.html, privacy-browser.html),
 * served from `localhost`, which browsers count as secure. The browser's install prompt, its
 * worker and push service are stand-ins: Add a shortcut shows the one way that fits; Now offers the
 * app after alerts are on or on a second visit, never on http, in the app or beside the alerts
 * card, and "Not now" keeps it away; Privacy's part deletes the subscription at the event and
 * everything this browser keeps.
 */
import { readFile } from "node:fs/promises";
import type { BrowserContext, Page } from "playwright-core";
import { afterAll, describe, expect, it } from "vitest";
import { launch } from "./chromium.js";

const browser = await launch();
const NOTIFY = new URL("../../notify/", import.meta.url);
const file = (path: string) => readFile(new URL(path, NOTIFY), "utf8");
const APP_JS = await file("src/lanstage_notify/static/app.js");
const PRIVACY_JS = await file("src/lanstage_notify/static/privacy.js");
const PAGE = await file("tests/fixtures/app-page.html");
const OFFER = await file("tests/fixtures/app-offer.html");
const PRIVACY = await file("tests/fixtures/privacy-browser.html");
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1"; // prettier-ignore
const HELD = { id: "s1", token: "t1", kind: "guest" };

interface Options {
  origin?: string;
  agent?: string;
  standalone?: boolean;
  /** The browser offers to install: a stand-in `beforeinstallprompt`, answered with this. */
  prompt?: "accepted" | "dismissed";
  held?: object;
  /** Now's alerts card shown (alerts are off here and the card asks). */
  card?: boolean;
  deleteStatus?: number;
}

interface Seen {
  method: string;
  path: string;
  auth: string | undefined;
}

/** A context whose `/` is `body` with `script`; every call to Notify's API is in `seen`. */
async function context(body: string, script: string, o: Options = {}) {
  if (browser === undefined) throw new Error("the suite runs only with a browser");
  const origin = o.origin ?? "http://localhost";
  const ctx = await browser.newContext({ ...(o.agent ? { userAgent: o.agent } : {}) });
  const seen: Seen[] = [];
  await ctx.route(`${origin}/**`, async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/" || url.pathname === "/notify/app") {
      const doc = `<!doctype html><html><body>${body}<script src="/static.js"></script></body></html>`; // prettier-ignore
      return route.fulfill({ contentType: "text/html", body: doc });
    }
    if (url.pathname === "/static.js") return route.fulfill({ contentType: "text/javascript", body: script }); // prettier-ignore
    seen.push({ method: route.request().method(), path: url.pathname, auth: route.request().headers().authorization }); // prettier-ignore
    if (url.pathname === "/api/notify/subscriptions/s1" && route.request().method() === "GET") {
      return route.fulfill({ json: { id: "s1", kind: "guest", preferences: { schedule: { event: true }, food: { event: false } } } }); // prettier-ignore
    }
    if (url.pathname === "/api/notify/subscriptions/s1") {
      return route.fulfill({ status: o.deleteStatus ?? 204, body: "" });
    }
    return route.fulfill({ status: 404, body: "" });
  });
  await ctx.addInitScript(
    ({ standalone, prompt, held }) => {
      const w = window as unknown as Record<string, unknown>;
      w.prompted = 0;
      w.unsubscribed = 0;
      if (standalone) Object.defineProperty(navigator, "standalone", { value: true });
      if (held) localStorage.setItem("lanstage-alerts", JSON.stringify(held));
      const sub = {
        unsubscribe: () => {
          w.unsubscribed = (w.unsubscribed as number) + 1;
          return Promise.resolve(true);
        },
      };
      const reg = { pushManager: { getSubscription: () => Promise.resolve(sub) } };
      Object.defineProperty(navigator, "serviceWorker", {
        value: { getRegistration: () => Promise.resolve(reg) },
      });
      if (prompt) {
        // As Chromium fires it once the page is installable, after the page's scripts ran.
        addEventListener("load", () => {
          const event = new Event("beforeinstallprompt", { cancelable: true });
          Object.assign(event, {
            prompt: () => {
              w.prompted = (w.prompted as number) + 1;
              return Promise.resolve();
            },
            userChoice: Promise.resolve({ outcome: prompt }),
          });
          setTimeout(() => dispatchEvent(event), 50);
        });
      }
    },
    { standalone: o.standalone ?? false, prompt: o.prompt ?? null, held: o.held ?? null },
  );
  return { ctx, seen, origin };
}

async function visit(ctx: BrowserContext, url: string): Promise<Page> {
  const tab = await ctx.newPage();
  await tab.goto(url);
  return tab;
}

const shownWay = (tab: Page) =>
  tab.evaluate(
    () =>
    [...document.querySelectorAll<HTMLElement>("[data-app]")].filter((e) => !e.hidden).map((e) => e.dataset.app), // prettier-ignore
  );

describe.skipIf(browser === undefined)(
  "Notify's app.js and privacy.js",
  { timeout: 60_000 },
  () => {
    afterAll(async () => {
      await browser?.close();
    });

    it("shows the one way to the app that works in this browser", async () => {
      // prettier-ignore
      const cases: [Options, string, string?][] = [
      [{}, "other"],
      [{ prompt: "accepted" }, "prompt"],
      [{ agent: IPHONE }, "ios"],
      [{}, "ios", "/notify/app?on=iphone"],
      [{ agent: IPHONE, standalone: true }, "installed"],
      [{ origin: "http://lan.test", prompt: "accepted" }, "insecure"],
      [{ origin: "http://lan.test" }, "ios", "/notify/app?on=iphone"],
    ];
      for (const [o, way, path] of cases) {
        const { ctx, origin } = await context(PAGE, APP_JS, o);
        try {
          const tab = await visit(ctx, `${origin}${path ?? "/notify/app"}`);
          await expect.poll(() => shownWay(tab), { message: JSON.stringify(o) }).toEqual([way]);
        } finally {
          await ctx.close();
        }
      }
    });

    it("asks the browser to install from our button, and then says the app is there", async () => {
      const { ctx, origin } = await context(PAGE, APP_JS, { prompt: "accepted" });
      try {
        const tab = await visit(ctx, `${origin}/notify/app`);
        await expect.poll(() => shownWay(tab)).toEqual(["prompt"]);
        await tab.locator("[data-app-install]").click();
        await expect.poll(() => shownWay(tab)).toEqual(["installed"]);
        expect(await tab.evaluate(() => (window as unknown as { prompted: number }).prompted)).toBe(1); // prettier-ignore
      } finally {
        await ctx.close();
      }
    });

    it("offers the app on Now on a second visit or once alerts are on, until Not now", async () => {
      const offer = (tab: Page) => tab.locator("[data-app-offer]");
      const { ctx, origin } = await context(OFFER, APP_JS, { prompt: "dismissed" });
      try {
        const first = await visit(ctx, `${origin}/`);
        await first.waitForTimeout(300);
        expect(await offer(first).isVisible()).toBe(false);
        // A new tab is a new browser session: the second visit.
        const second = await visit(ctx, `${origin}/`);
        await expect.poll(() => offer(second).isVisible()).toBe(true);
        await offer(second).locator("[data-app-later]").click();
        expect(await offer(second).isVisible()).toBe(false);
        const third = await visit(ctx, `${origin}/`);
        await third.waitForTimeout(300);
        expect(await offer(third).isVisible()).toBe(false);
      } finally {
        await ctx.close();
      }
      const on = await context(OFFER, APP_JS, { prompt: "dismissed", held: HELD });
      try {
        const tab = await visit(on.ctx, `${on.origin}/`);
        await expect.poll(() => offer(tab).isVisible()).toBe(true);
        // Get asks the browser itself, which Chromium offers again on a later page once dismissed.
        await offer(tab).locator("[data-app-get]").click();
        await expect.poll(() => tab.evaluate(() => (window as unknown as { prompted: number }).prompted)).toBe(1); // prettier-ignore
        expect(tab.url()).toBe(`${on.origin}/`);
      } finally {
        await on.ctx.close();
      }
    });

    it("never offers the app on http, inside it, beside the alerts card, or where it cannot install", async () => {
      const card = '<section data-alerts="now">Know when plans change</section>';
      // prettier-ignore
      const cases: [string, Options][] = [
      [OFFER, { origin: "http://lan.test", prompt: "dismissed", held: HELD }],
      [OFFER, { agent: IPHONE, standalone: true, held: HELD }],
      [card + OFFER, { prompt: "dismissed", held: HELD }],
      [OFFER, { held: HELD }],
    ];
      for (const [body, o] of cases) {
        const { ctx, origin } = await context(body, APP_JS, o);
        try {
          const tab = await visit(ctx, `${origin}/`);
          await tab.waitForTimeout(300);
          expect(await tab.locator("[data-app-offer]").isVisible(), JSON.stringify(o)).toBe(false);
        } finally {
          await ctx.close();
        }
      }
      // An iPhone gets the link to its steps instead of the browser's prompt.
      const { ctx, origin } = await context(OFFER, APP_JS, { agent: IPHONE, held: HELD });
      try {
        const tab = await visit(ctx, `${origin}/`);
        await expect.poll(() => tab.locator("[data-app-offer]").isVisible()).toBe(true);
        expect(await tab.locator("[data-app-get]").getAttribute("href")).toBe("/notify/app");
      } finally {
        await ctx.close();
      }
    });

    it("hides the offer without a network or on a kept copy, and shows it again with the network", async () => {
      const offer = (tab: Page) => tab.locator("[data-app-offer]");
      const { ctx, origin } = await context(OFFER, APP_JS, { prompt: "dismissed", held: HELD });
      try {
        const tab = await visit(ctx, `${origin}/`);
        await expect.poll(() => offer(tab).isVisible()).toBe(true);
        await ctx.setOffline(true);
        await expect.poll(() => offer(tab).isVisible()).toBe(false);
        await ctx.setOffline(false);
        await expect.poll(() => offer(tab).isVisible()).toBe(true);
      } finally {
        await ctx.close();
      }
      // The worker's copy carries its mark (sw.js); live.js's first read online redraws without it.
      const mark = '<main><div class="lanstage-offline" role="status">Offline, showing 18:40</div>';
      const kept = await context(`${mark}${OFFER}</main>`, APP_JS, { prompt: "dismissed", held: HELD }); // prettier-ignore
      try {
        const tab = await visit(kept.ctx, `${kept.origin}/`);
        await tab.waitForTimeout(300);
        expect(await offer(tab).isVisible()).toBe(false);
        await tab.evaluate(() => document.querySelector(".lanstage-offline")?.remove());
        await expect.poll(() => offer(tab).isVisible()).toBe(true);
      } finally {
        await kept.ctx.close();
      }
    });

    it("shows what this browser gave the event, and deletes it at the event and here", async () => {
      const { ctx, seen, origin } = await context(PRIVACY, PRIVACY_JS, { held: HELD });
      try {
        const tab = await visit(ctx, `${origin}/`);
        await tab.evaluate(async () => {
          localStorage.setItem("lanstage-news-seen", "2026-12-24T18:00:00Z");
          localStorage.setItem("other-site-key", "stays");
          const texts = { event: "Demo Event", topics: { schedule: "Schedule", food: "Food" } };
          await (await caches.open("lanstage-alerts")).put("/notify/alerts-texts", Response.json(texts)); // prettier-ignore
          await (await caches.open("lanstage-hub")).put("/", new Response("<main>Now</main>"));
        });
        await tab.reload();
        const part = tab.locator("[data-browser-privacy]");
        await expect.poll(() => part.isVisible()).toBe(true);
        await expect
          .poll(() => tab.locator("[data-browser-topics]").textContent())
          .toBe("Schedule");
        expect(await tab.locator("[data-browser-none]").isVisible()).toBe(false);
        await tab.locator("[data-browser-delete]").click();
        await expect.poll(() => tab.locator("[data-browser-done]").isVisible()).toBe(true);
        expect(seen.filter((s) => s.method === "DELETE")).toEqual([
          { method: "DELETE", path: "/api/notify/subscriptions/s1", auth: "Bearer t1" },
        ]);
        const left = await tab.evaluate(async () => ({
          keys: Object.keys(localStorage),
          caches: await caches.keys(),
          unsubscribed: (window as unknown as { unsubscribed: number }).unsubscribed,
        }));
        expect(left).toEqual({ keys: ["other-site-key"], caches: [], unsubscribed: 1 });
        expect(await tab.locator("[data-browser-none]").isVisible()).toBe(true);
      } finally {
        await ctx.close();
      }
    });

    it("keeps everything when the event cannot be reached, so the button can be tried again", async () => {
      const { ctx, origin } = await context(PRIVACY, PRIVACY_JS, { held: HELD, deleteStatus: 503 });
      try {
        const tab = await visit(ctx, `${origin}/`);
        await tab.locator("[data-browser-delete]").click();
        await expect.poll(() => tab.locator("[data-browser-delete]").isEnabled()).toBe(true);
        expect(await tab.evaluate(() => localStorage.getItem("lanstage-alerts"))).not.toBeNull();
        expect(await tab.locator("[data-browser-done]").isVisible()).toBe(false);
      } finally {
        await ctx.close();
      }
    });

    it("says a browser without alerts gave nothing", async () => {
      const { ctx, seen, origin } = await context(PRIVACY, PRIVACY_JS);
      try {
        const tab = await visit(ctx, `${origin}/`);
        await expect.poll(() => tab.locator("[data-browser-none]").isVisible()).toBe(true);
        expect(await tab.locator("[data-browser-some]").isVisible()).toBe(false);
        expect(seen).toEqual([]);
      } finally {
        await ctx.close();
      }
    });
  },
);
