/// <reference lib="dom" />
/**
 * Notify's bell.js (#1578) in Chromium, on the hub's menu as every attendee page draws it
 * (packages/ui's hubBar): the bell counts the news this browser has not read on any page, Games,
 * Food and Play as Now, read with this browser's subscription token or the session; a guest
 * without alerts asks nothing, and neither does the bell page itself, which marks what is new.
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
  await ctx.route("http://localhost/**", async (route) => {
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
      if (token) {
        localStorage.setItem("lanstage-alerts", JSON.stringify({ id: "s1", token: "t1", kind: "guest" })); // prettier-ignore
      }
    },
    { token: o.token ?? false, seen: SEEN },
  );
  const tab = await ctx.newPage();
  await tab.goto("http://localhost/");
  return { tab, ctx, reads };
}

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
});
