/// <reference lib="dom" />
/**
 * Notify's bell.js (#1578) in Chromium, on the hub's menu as every attendee page draws it
 * (packages/ui's hubBar): the bell counts the news this browser has not read on any page, Games,
 * Food and Play as Now, read with this browser's subscription token or the session; a guest
 * without alerts asks nothing, and neither does the bell page itself, which marks what is new.
 * The count goes on the installed app's icon too, and the menu's script registers the hostname's
 * one worker and hides Add a shortcut where nothing can be installed (#1559; L4 A, E15 A).
 */
import { readFile } from "node:fs/promises";
import { hubBar } from "@lanstage/ui";
import type { BrowserContext, Page } from "playwright-core";
import { afterAll, describe, expect, it } from "vitest";
import { launch } from "./chromium.js";

const browser = await launch();
const NOTIFY = new URL("../../notify/", import.meta.url);
const SCRIPT = await readFile(new URL("src/lanstage_notify/static/bell.js", NOTIFY), "utf8");
const SEEN = "2026-12-24T18:00:00Z";
const NEWS = ["2026-12-24T17:00:00Z", "2026-12-24T18:30:00Z", "2026-12-24T19:00:00Z"];

interface Options {
  current?: string;
  signedIn?: boolean;
  token?: boolean;
  news?: string[];
  origin?: string;
}

/** The page and every authorization header its inbox reads carried ("" for none). */
async function open(o: Options = {}): Promise<{ tab: Page; ctx: BrowserContext; reads: string[] }> {
  if (browser === undefined) throw new Error("the suite runs only with a browser");
  const ctx = await browser.newContext();
  const reads: string[] = [];
  const bar = hubBar({
    event: { name: "Demo Event" },
    current: o.current ?? "games",
    session: o.signedIn ? { rights: new Set() } : null,
    signIn: "/admin/sign-in",
  });
  const origin = o.origin ?? "http://localhost";
  await ctx.route(`${origin}/**`, async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/") {
      return route.fulfill({
        contentType: "text/html",
        body: `<!doctype html><body>${String(bar)}</body>`,
      });
    }
    if (url.pathname === "/notify/static/bell.js") {
      return route.fulfill({ contentType: "text/javascript", body: SCRIPT });
    }
    if (url.pathname === "/api/notify/inbox") {
      reads.push(route.request().headers().authorization ?? "");
      const notifications = (o.news ?? NEWS).map((at, i) => ({ id: `n${i}`, created_at: at }));
      return route.fulfill({ json: { notifications } });
    }
    return route.fulfill({ status: 404, body: "" });
  });
  await ctx.addInitScript(
    ({ token, seen }) => {
      localStorage.setItem("lanstage-news-seen", seen);
      // The browser's parts a test cannot drive: the icon's number and the worker.
      const w = window as unknown as { badges: number[]; workers: unknown[] };
      w.badges = [];
      w.workers = [];
      Object.assign(navigator, {
        setAppBadge: (n: number) => Promise.resolve(void w.badges.push(n)),
        clearAppBadge: () => Promise.resolve(void w.badges.push(0)),
      });
      Object.defineProperty(navigator, "serviceWorker", {
        value: { register: (...args: unknown[]) => Promise.resolve(void w.workers.push(args)) },
      });
      if (token) {
        localStorage.setItem("lanstage-alerts", JSON.stringify({ id: "s1", token: "t1", kind: "guest" })); // prettier-ignore
      }
    },
    { token: o.token ?? false, seen: SEEN },
  );
  const tab = await ctx.newPage();
  await tab.goto(`${origin}/`);
  return { tab, ctx, reads };
}

const badges = (tab: Page) => tab.evaluate(() => (window as unknown as { badges: number[] }).badges); // prettier-ignore
const workers = (tab: Page) => tab.evaluate(() => (window as unknown as { workers: unknown[] }).workers); // prettier-ignore
/** The number the worker adds a push to (sw.js). */
const kept = (tab: Page) =>
  tab.evaluate(async () => {
    const answer = await (await caches.open("lanstage-alerts")).match("/notify/badge");
    return answer ? ((await answer.json()) as unknown) : null;
  });
const badge = (tab: Page) => tab.locator(".lanstage-hubbell__count");
const label = (tab: Page) => tab.locator(".lanstage-hubbell").getAttribute("aria-label");

describe.skipIf(browser === undefined)("Notify's bell.js", { timeout: 60_000 }, () => {
  afterAll(async () => {
    await browser?.close();
  });

  it("counts what came after the bell page's last visit on every page, with this browser's token", async () => {
    // prettier-ignore
    for (const current of ["now", "games", "food", "play"]) {
      const { tab, ctx, reads } = await open({ current, token: true });
      try {
        await expect.poll(() => badge(tab).textContent()).toBe("2");
        expect(await label(tab)).toBe("News, 2 unread");
        expect(reads).toEqual(["Bearer t1"]);
      } finally {
        await ctx.close();
      }
    }
  });

  it("reads with the session when this browser has no alerts", async () => {
    const { tab, ctx, reads } = await open({ signedIn: true });
    try {
      await expect.poll(() => badge(tab).textContent()).toBe("2");
      expect(reads).toEqual([""]);
    } finally {
      await ctx.close();
    }
  });

  it("asks nothing for a guest without alerts, nor on the bell page, and draws no zero", async () => {
    // prettier-ignore
    for (const o of [{}, { current: "news", token: true }] as Options[]) {
      const { tab, ctx, reads } = await open(o);
      try {
        await tab.waitForTimeout(300);
        expect(reads).toEqual([]);
        expect(await badge(tab).count()).toBe(0);
      } finally {
        await ctx.close();
      }
    }
    const read = await open({ token: true, news: [NEWS[0] ?? ""] });
    try {
      await expect.poll(() => read.reads.length).toBe(1);
      await read.tab.waitForTimeout(200);
      expect(await badge(read.tab).count()).toBe(0);
      expect(await label(read.tab)).toBe("News");
    } finally {
      await read.ctx.close();
    }
  });

  it("puts the count on the app's icon and keeps it for the worker; the bell page clears both", async () => {
    const { tab, ctx } = await open({ current: "now", token: true });
    try {
      await expect.poll(() => badges(tab)).toEqual([2]);
      // The icon's number is set at once; the worker's copy lands a moment later.
      await expect.poll(() => kept(tab)).toEqual({ n: 2 });
    } finally {
      await ctx.close();
    }
    const bell = await open({ current: "news", token: true });
    try {
      await expect.poll(() => badges(bell.tab)).toEqual([0]);
      await expect.poll(() => kept(bell.tab)).toEqual({ n: 0 });
    } finally {
      await bell.ctx.close();
    }
  });

  it("registers the hostname's one worker, and offers the app only where it can be installed", async () => {
    const { tab, ctx } = await open({ current: "games" });
    try {
      await expect.poll(() => workers(tab)).toEqual([["/notify/sw.js", { scope: "/" }]]);
      expect(await tab.locator('.lanstage-hubmore__item[data-hub="app"]').getAttribute("hidden")).toBeNull(); // prettier-ignore
    } finally {
      await ctx.close();
    }
    // Plain http, as the IP-mode stack serves: no worker, no install (E15 A).
    const plain = await open({ current: "games", origin: "http://demo.test" });
    try {
      await expect.poll(() => plain.tab.locator('.lanstage-hubmore__item[data-hub="app"]').getAttribute("hidden")).toBe(""); // prettier-ignore
      expect(await workers(plain.tab)).toEqual([]);
    } finally {
      await plain.ctx.close();
    }
  });
});
