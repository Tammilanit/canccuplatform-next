/// <reference lib="dom" />
/**
 * Notify's alerts.js (#1558; U4 A, D20 A, E4 A, E12 A, E15 A of the App track's plan) in Chromium,
 * on the question as Notify draws it (tests/fixtures/alerts-ask.html), served from `localhost`,
 * which browsers count as secure. The browser's permission and push service are stand-ins, and
 * Notify's API answers here, so each step shows what the script asks of them: "Not now" costs
 * nothing and keeps the card away that day; only "Turn on alerts" asks the browser; a blocked
 * browser gets the way to unblock; a browser that lost its token subscribes again without one
 * (the push secret proves it, which Notify's tests check); signing in claims the guest's
 * subscription; plain http, Discord's own browser and an iPhone off the home screen each say why.
 */
import { readFile } from "node:fs/promises";
import type { BrowserContext, Page } from "playwright-core";
import { afterAll, describe, expect, it } from "vitest";
import { launch } from "./chromium.js";

const browser = await launch();
const NOTIFY = new URL("../../notify/", import.meta.url);
const SCRIPT = await readFile(new URL("src/lanstage_notify/static/alerts.js", NOTIFY), "utf8");
const ASK = await readFile(new URL("tests/fixtures/alerts-ask.html", NOTIFY), "utf8");
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1"; // prettier-ignore
const DISCORD = "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36 Discord/250.0"; // prettier-ignore

interface Seen {
  method: string;
  path: string;
  auth: string | undefined;
  body: unknown;
}

interface Options {
  origin?: string;
  permission?: NotificationPermission;
  answer?: NotificationPermission;
  pushed?: boolean;
  signedIn?: boolean;
  held?: object;
  agent?: string;
  claim?: number;
  where?: "now" | "news";
  /** Cache.put takes this long: a write the page did not wait for lands after a later one. */
  slowPut?: number;
}

/** The page, its context, and every call it made to Notify's API. */
async function open(o: Options = {}): Promise<{ tab: Page; ctx: BrowserContext; seen: Seen[] }> {
  if (browser === undefined) throw new Error("the suite runs only with a browser");
  const origin = o.origin ?? "http://localhost";
  const ctx = await browser.newContext({ ...(o.agent ? { userAgent: o.agent } : {}) });
  const seen: Seen[] = [];
  let card = o.signedIn ? ASK.replace('data-signed-in="0"', 'data-signed-in="1"') : ASK;
  if (o.where === "news") card = card.replace('data-alerts="now"', 'data-alerts="news"');
  await ctx.route(`${origin}/**`, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname === "/") {
      const doc = `<!doctype html><html><body>${card}<script src="/notify/static/alerts.js"></script></body></html>`; // prettier-ignore
      return route.fulfill({ contentType: "text/html", body: doc });
    }
    if (url.pathname === "/notify/static/alerts.js") {
      return route.fulfill({ contentType: "text/javascript", body: SCRIPT });
    }
    const body = request.postData();
    seen.push({
      method: request.method(),
      path: url.pathname,
      auth: request.headers().authorization,
      body: body ? JSON.parse(body) : undefined,
    });
    if (url.pathname === "/api/notify/push-key") {
      return route.fulfill({ json: { vapid_public_key: "BAAA" } });
    }
    if (url.pathname === "/api/notify/subscriptions") {
      return route.fulfill({ status: 201, json: { id: "s_new", subscription_token: "t_new", kind: "guest" } }); // prettier-ignore
    }
    if (url.pathname.endsWith("/claim")) {
      return route.fulfill({ status: o.claim ?? 200, json: { id: "s_old", kind: "user" } });
    }
    return route.fulfill({ status: 404, json: {} });
  });
  // The browser's own parts, which a test cannot drive for real: the permission and its
  // question, the worker and the push service.
  await ctx.addInitScript(
    ({ permission, answer, pushed, held, slowPut }) => {
      const w = window as unknown as Record<string, unknown>;
      if (slowPut) {
        const put = Object.getOwnPropertyDescriptor(Cache.prototype, "put")?.value as Cache["put"];
        Cache.prototype.put = async function (this: Cache, ...args: Parameters<Cache["put"]>) {
          await new Promise((r) => setTimeout(r, slowPut));
          return put.apply(this, args);
        };
      }
      w.asked = 0;
      let now = permission;
      Object.defineProperty(window, "Notification", {
        value: {
          get permission() {
            return now;
          },
          requestPermission: () => {
            w.asked = (w.asked as number) + 1;
            now = answer;
            return Promise.resolve(now);
          },
        },
      });
      const sub = {
        toJSON: () => ({ endpoint: "https://push.example.test/b1", keys: { p256dh: "p", auth: "a" } }), // prettier-ignore
        unsubscribe: () => Promise.resolve(true),
      };
      const reg = {
        pushManager: {
          getSubscription: () => Promise.resolve(pushed ? sub : null),
          subscribe: () => Promise.resolve(sub),
        },
      };
      Object.defineProperty(navigator, "serviceWorker", {
        value: {
          register: () => Promise.resolve(reg),
          ready: Promise.resolve(reg),
          getRegistration: () => Promise.resolve(reg),
        },
      });
      if (!("PushManager" in window)) Object.defineProperty(window, "PushManager", { value: {} });
      if (held) localStorage.setItem("lanstage-alerts", JSON.stringify(held));
    },
    {
      permission: o.permission ?? "default",
      answer: o.answer ?? "granted",
      pushed: o.pushed ?? false,
      held: o.held ?? null,
      slowPut: o.slowPut ?? 0,
    },
  );
  const tab = await ctx.newPage();
  await tab.goto(`${origin}/`);
  return { tab, ctx, seen };
}

const card = (tab: Page) => tab.locator("[data-alerts]");
const held = (tab: Page) => tab.evaluate(() => localStorage.getItem("lanstage-alerts"));
/** The subscription as the worker reads it (sw.js), or null. */
const kept = (tab: Page) =>
  tab.evaluate(async () => {
    const answer = await (
      await caches.open("lanstage-alerts")
    ).match("/notify/alerts-subscription");
    return answer ? ((await answer.json()) as unknown) : null;
  });

describe.skipIf(browser === undefined)("Notify's alerts.js", { timeout: 60_000 }, () => {
  afterAll(async () => {
    await browser?.close();
  });

  it("asks with our question first, and Not now costs nothing and keeps the card away that day", async () => {
    // prettier-ignore
    const { tab, ctx, seen } = await open();
    try {
      await expect.poll(() => card(tab).isVisible()).toBe(true);
      await tab.getByRole("button", { name: "Turn on", exact: true }).click();
      expect(await tab.locator("[data-alerts-sheet]").isVisible()).toBe(true);
      await tab.getByRole("button", { name: "Not now" }).click();
      expect(await tab.locator("[data-alerts-sheet]").isVisible()).toBe(false);
      expect(await card(tab).isVisible()).toBe(false);
      expect(await tab.evaluate(() => (window as unknown as { asked: number }).asked)).toBe(0);
      await tab.reload();
      await tab.waitForTimeout(200);
      expect(await card(tab).isVisible()).toBe(false);
      expect(seen).toEqual([]);
    } finally {
      await ctx.close();
    }
  });

  it("turns alerts on only after Turn on alerts, and keeps the token in this browser", async () => {
    // prettier-ignore
    const { tab, ctx, seen } = await open();
    try {
      await tab.getByRole("button", { name: "Turn on", exact: true }).click();
      await tab.getByRole("button", { name: "Turn on alerts" }).click();
      await expect.poll(() => held(tab)).toBe('{"id":"s_new","token":"t_new","kind":"guest"}');
      expect(await tab.evaluate(() => (window as unknown as { asked: number }).asked)).toBe(1);
      const made = seen.find((s) => s.path === "/api/notify/subscriptions");
      expect(made?.body).toEqual({ push: { endpoint: "https://push.example.test/b1", keys: { p256dh: "p", auth: "a" } } }); // prettier-ignore
      expect(made?.auth).toBeUndefined();
      // The card hides after the token is stored and the words are kept: poll, not one read.
      await expect.poll(() => card(tab).isVisible()).toBe(false);
      // The worker moves the subscription when the browser rotates it (#1578): it reads id and
      // token here, as it cannot read the page's own storage.
      await expect.poll(() => kept(tab)).toEqual({ id: "s_new", token: "t_new" });
      // The worker's words for a push whose details cannot load (E6 A).
      const words: unknown = await tab.evaluate(async () => {
        const kept = await (await caches.open("lanstage-alerts")).match("/notify/alerts-texts");
        return kept ? ((await kept.json()) as unknown) : undefined;
      });
      expect(words).toMatchObject({ event: "Demo Event", topics: { schedule: "Schedule" } });
    } finally {
      await ctx.close();
    }
  });

  it("tells a blocked browser how to unblock on the bell page, before and after it is asked, and Now stays quiet", async () => {
    // prettier-ignore
    const now = await open({ permission: "denied" });
    try {
      await expect.poll(() => card(now.tab).getAttribute("data-state")).toBe("blocked");
      expect(await card(now.tab).isVisible()).toBe(false);
    } finally {
      await now.ctx.close();
    }
    for (const o of [{ permission: "denied" }, { answer: "denied" }] as Options[]) {
      o.where = "news";
      const { tab, ctx, seen } = await open(o);
      try {
        if (o.answer) {
          await tab.getByRole("button", { name: "Turn on", exact: true }).click();
          await tab.getByRole("button", { name: "Turn on alerts" }).click();
        }
        await expect.poll(() => card(tab).getAttribute("data-state")).toBe("blocked");
        expect(await card(tab).isVisible()).toBe(true);
        expect(await card(tab).textContent()).toContain("allow notifications, then reload");
        expect(await tab.locator("[data-alerts-on]").isVisible()).toBe(false);
        expect(seen.filter((s) => s.method === "POST")).toEqual([]);
      } finally {
        await ctx.close();
      }
    }
  });

  it("subscribes again without a token when this browser lost it (E12 A)", async () => {
    const { tab, ctx, seen } = await open({ permission: "granted", pushed: true });
    try {
      await tab.getByRole("button", { name: "Turn on", exact: true }).click();
      await tab.getByRole("button", { name: "Turn on alerts" }).click();
      await expect.poll(() => held(tab)).toContain('"token":"t_new"');
      const made = seen.find((s) => s.path === "/api/notify/subscriptions");
      expect(made?.auth).toBeUndefined();
      expect(made?.body).toMatchObject({ push: { keys: { auth: "a" } } });
    } finally {
      await ctx.close();
    }
  });

  it("claims the guest's subscription once signed in, and drops a token Notify does not know", async () => {
    // prettier-ignore
    const guest = { id: "s_old", token: "t_old", kind: "guest" };
    const { tab, ctx, seen } = await open({ signedIn: true, permission: "granted", held: guest });
    try {
      await expect.poll(() => held(tab)).toBe('{"id":"s_old","token":"t_old","kind":"user"}');
      const claim = seen.find((s) => s.path === "/api/notify/subscriptions/s_old/claim");
      expect(claim?.auth).toBe("Bearer t_old");
    } finally {
      await ctx.close();
    }
    const wrong = await open({ signedIn: true, permission: "granted", held: guest, claim: 404 });
    try {
      await expect.poll(() => held(wrong.tab)).toBeNull();
      await expect.poll(() => kept(wrong.tab)).toBeNull();
    } finally {
      await wrong.ctx.close();
    }
    const out = await open({ permission: "granted", held: guest });
    try {
      // A browser that turned alerts on before the worker read them here gets them kept too.
      await expect.poll(() => kept(out.tab)).toEqual({ id: "s_old", token: "t_old" });
      await out.tab.waitForTimeout(200);
      expect(out.seen.filter((s) => s.path.endsWith("/claim"))).toEqual([]);
    } finally {
      await out.ctx.close();
    }
  });

  // #1642: the page keeps the token it holds for the worker, then the claim's 404 drops it. Neither
  // write was waited for, so a keep that landed after the drop left the dropped token kept.
  it("drops the kept token on a refused claim even when keeping it again lands late", async () => {
    // prettier-ignore
    const guest = { id: "s_old", token: "t_old", kind: "guest" };
    const { tab, ctx } = await open({ signedIn: true, permission: "granted", held: guest, claim: 404, slowPut: 150 }); // prettier-ignore
    try {
      await expect.poll(() => held(tab)).toBeNull();
      await tab.waitForTimeout(400);
      expect(await kept(tab)).toBeNull();
    } finally {
      await ctx.close();
    }
  });

  it("takes over the subscription the worker made anew at a rotation, or goes off when it could not (#1578)", async () => {
    // prettier-ignore
    const guest = { id: "s_old", token: "t_old", kind: "guest" };
    const { tab, ctx, seen } = await open({ signedIn: true, permission: "granted", held: { ...guest, kind: "user" } }); // prettier-ignore
    const put = (value: object) =>
      tab.evaluate(async (v) => {
        const cache = await caches.open("lanstage-alerts");
        await cache.put("/notify/alerts-subscription", Response.json(v));
      }, value);
    try {
      await expect.poll(() => kept(tab)).toEqual({ id: "s_old", token: "t_old" });
      // The worker subscribed anew without a session: a guest's, which signing in claims.
      await put({ id: "s_w", token: "t_w", kind: "guest", replaces: "s_old" });
      await tab.reload();
      await expect.poll(() => held(tab)).toBe('{"id":"s_w","token":"t_w","kind":"user"}');
      const claim = seen.find((s) => s.path === "/api/notify/subscriptions/s_w/claim");
      expect(claim?.auth).toBe("Bearer t_w");
      await expect.poll(() => kept(tab)).toEqual({ id: "s_w", token: "t_w" });
      // An entry that replaces another subscription is not this page's to take.
      await put({ id: "s_x", token: "t_x", kind: "guest", replaces: "s_other" });
      await tab.reload();
      await tab.waitForTimeout(200);
      expect(JSON.parse((await held(tab)) ?? "null")).toMatchObject({ id: "s_old" });
      // The event refused the new one: alerts are off here, and the card asks again.
      await put({ gone: "s_old" });
      await tab.reload();
      await expect.poll(() => held(tab)).toBeNull();
      await expect.poll(() => card(tab).getAttribute("data-state")).toBe("off");
      expect(await card(tab).isVisible()).toBe(true);
    } finally {
      await ctx.close();
    }
  });

  it("says why alerts cannot be turned on: plain http, Discord's browser, an iPhone off the home screen", async () => {
    // prettier-ignore
    const cases: [Options, string, string][] = [
      [{ origin: "http://lan.test" }, "insecure", "over https"],
      [{ agent: DISCORD }, "inapp", "Open in browser"],
      [{ agent: IPHONE }, "ios", "from the home screen"],
    ];
    for (const [o, state, words] of cases) {
      const { tab, ctx } = await open(o);
      try {
        await expect.poll(() => card(tab).getAttribute("data-state")).toBe(state);
        expect(await card(tab).isVisible()).toBe(true);
        expect(await card(tab).textContent()).toContain(words);
        // Only an iPhone has a way on: the steps for its home screen (E3 A, #1559).
        expect(await tab.locator("[data-alerts-on]").isVisible()).toBe(state === "ios");
        expect(await tab.locator("[data-alerts-copy]").isVisible()).toBe(state === "inapp");
      } finally {
        await ctx.close();
      }
    }
  });

  it("sends an iPhone that asks for alerts to the steps for its home screen first (#1559, E3 A)", async () => {
    const { tab, ctx, seen } = await open({ agent: IPHONE });
    try {
      await expect.poll(() => card(tab).getAttribute("data-state")).toBe("ios");
      await ctx.route("http://localhost/notify/app**", (route) =>
        route.fulfill({ contentType: "text/html", body: "<main>steps</main>" }),
      );
      await tab.locator("[data-alerts-on]").click();
      await tab.waitForURL("http://localhost/notify/app?for=alerts");
      // Neither our question nor the browser's: an iPhone off the home screen cannot say yes.
      expect(seen.filter((s) => s.path.startsWith("/api/notify/subscriptions"))).toEqual([]);
    } finally {
      await ctx.close();
    }
  });
});
