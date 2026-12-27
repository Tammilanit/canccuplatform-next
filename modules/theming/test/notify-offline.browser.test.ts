/// <reference lib="dom" />
/**
 * The app on the phone in a real browser (#1559; D3 A, D19 A, E1 A of the App track's plan), on
 * `localhost`, which browsers count as secure, with Notify's real worker (sw.js, which imports
 * admin's) and menu script (bell.js) served by a small server: the event's manifest is valid and
 * the app installable, in Chromium; Now, the schedule and the news open without a network as last
 * seen, marked with their time, in Chromium and in WebKit where it starts, and the mark goes at the
 * first read once the network is back; and signing out leaves nothing personal behind (admin's
 * Clear-Site-Data). The pages are Notify's own fixtures, which its tests keep equal to the pages.
 */
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { IncomingMessage, Server, ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { hubBar } from "@lanstage/ui";
import { webkit } from "playwright-core";
import type { Browser, BrowserContext, Page } from "playwright-core";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { appManifest } from "../src/app-manifest.js";
import { initialsSvg } from "../src/logo.js";
import { revisionZero } from "../src/theme.js";
import { launch } from "./chromium.js";

const NOTIFY = new URL("../../notify/", import.meta.url);
const ADMIN = new URL("../../admin/", import.meta.url);
const read = (base: URL, path: string) => readFile(new URL(path, base), "utf8");
const UI_CSS = await readFile(new URL("../node_modules/@lanstage/ui/ui.css", import.meta.url), "utf8"); // prettier-ignore
const FILES: Record<string, [string, string]> = {
  "/notify/sw.js": ["text/javascript", await read(NOTIFY, "src/lanstage_notify/static/sw.js")],
  "/notify/static/bell.js": ["text/javascript", await read(NOTIFY, "src/lanstage_notify/static/bell.js")], // prettier-ignore
  "/notify/static/live.js": ["text/javascript", await read(NOTIFY, "src/lanstage_notify/static/live.js")], // prettier-ignore
  "/notify/static/notify.css": ["text/css", await read(NOTIFY, "src/lanstage_notify/static/notify.css")], // prettier-ignore
  "/notify/static/ui.css": ["text/css", UI_CSS],
  "/admin/static/sw.js": ["text/javascript", await read(ADMIN, "src/lanstage_admin/static/sw.js")],
  "/admin/static/ui.css": ["text/css", UI_CSS],
  "/admin/static/shell.js": ["text/javascript", "// shell"],
  "/admin/static/undo.js": ["text/javascript", "// undo"],
  "/admin/static/find.js": ["text/javascript", "// find"],
  "/admin/offline": ["text/html", "<!doctype html><title>You're offline</title>"],
  // Where sign-out lands: an empty 404 there is a browser error page, not the URL it waits for.
  "/admin/sign-in": ["text/html", "<!doctype html><title>Sign in</title>"],
};
const PAGES: Record<string, [string, string]> = {
  "/": ["Now", "now-guest.html"],
  "/notify/schedule": ["Schedule", "schedule-list.html"],
  "/notify/news": ["News", "news-guest.html"],
};
const MEMBER = await read(NOTIFY, "tests/fixtures/now-member.html");
const SESSION = "lanstage_session=member";

/** The tag of a page's answer, which Now and Schedule also carry on their <main> for live.js. */
const etag = (path: string, signedIn: boolean) => `"${path}:${signedIn ? "member" : "guest"}"`;

/** The pages as Notify draws them: the menu, the page's <main> with its tag, the manifest and the
 * scripts. */
async function page(path: string, signedIn: boolean): Promise<string> {
  const [title, fixture] = PAGES[path] ?? ["", ""];
  const drawn = path === "/" && signedIn ? MEMBER : await read(NOTIFY, `tests/fixtures/${fixture}`);
  const main = drawn.replace(/<main class="(lanstage-now|lanstage-sched-page)"/, (open) => `${open} data-etag='${etag(path, signedIn)}'`); // prettier-ignore
  const bar = hubBar({
    event: { name: "Demo Event" },
    current: title === "Now" ? "now" : title === "News" ? "news" : "schedule",
    flags: {},
    session: signedIn ? { rights: new Set() } : null,
    signIn: "/admin/sign-in",
  });
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title><link rel="stylesheet" href="/notify/static/ui.css"><link rel="stylesheet" href="/notify/static/notify.css"><link rel="manifest" href="/theming/manifest.webmanifest"></head><body class="lanstage-page lanstage-surface lanstage-surface--hub">${String(bar)}${main}<script src="/notify/static/live.js" defer></script></body></html>`; // prettier-ignore
}

interface Site {
  origin: string;
  /** Stops answering: the network is gone, as on a saturated venue Wi-Fi. */
  down: () => void;
  up: () => void;
  close: () => Promise<void>;
}

async function site(icons: "svg" | "png"): Promise<Site> {
  const theme = revisionZero(undefined).theme;
  const png = await sharp({ create: { width: 512, height: 512, channels: 3, background: "#3b82f6" } }).png().toBuffer(); // prettier-ignore
  const small = await sharp(png).resize(192, 192).png().toBuffer();
  if (icons === "png") {
    theme.icon_urls = { "192": "/theming/a/i192.png", "512": "/theming/a/i512.png", maskable_512: "/theming/a/m512.png" }; // prettier-ignore
  }
  let online = true;
  const answer = async (req: IncomingMessage, res: ServerResponse) => {
    if (!online) return void req.socket.destroy();
    const url = new URL(req.url ?? "/", "http://localhost");
    const signedIn = (req.headers.cookie ?? "").includes(SESSION);
    if (url.pathname === "/admin/sign-out" && req.method === "POST") {
      // As admin's sign-out answers (modules/admin auth_routes.py, sign_out_page).
      res.writeHead(303, {
        location: "/admin/sign-in",
        "set-cookie": "lanstage_session=; Max-Age=0; Path=/",
        "clear-site-data": '"cache", "storage"',
      });
      return void res.end();
    }
    if (url.pathname in PAGES) {
      const tag = etag(url.pathname, signedIn);
      if (req.headers["if-none-match"] === tag) {
        res.writeHead(304, { etag: tag });
        return void res.end();
      }
      const headers = { "content-type": "text/html; charset=utf-8", "cache-control": "private, no-cache", "x-lanstage-offline": "keep", etag: tag }; // prettier-ignore
      res.writeHead(200, headers);
      return void res.end(await page(url.pathname, signedIn));
    }
    if (url.pathname === "/theming/manifest.webmanifest") {
      res.writeHead(200, { "content-type": "application/manifest+json" });
      return void res.end(JSON.stringify(appManifest("Demo Event", theme)));
    }
    if (url.pathname === "/theming/logo") {
      res.writeHead(200, { "content-type": "image/svg+xml" });
      return void res.end(initialsSvg("DE", theme.tokens.colors));
    }
    if (url.pathname.startsWith("/theming/a/")) {
      res.writeHead(200, { "content-type": "image/png" });
      return void res.end(url.pathname.includes("192") ? small : png);
    }
    const file = FILES[url.pathname];
    if (file === undefined) {
      res.writeHead(404);
      return void res.end();
    }
    const headers: Record<string, string> = { "content-type": file[0], "cache-control": "no-cache" }; // prettier-ignore
    if (url.pathname === "/notify/sw.js") headers["service-worker-allowed"] = "/";
    res.writeHead(200, headers);
    res.end(file[1]);
  };
  const server: Server = createServer((req, res) => void answer(req, res));
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const { port } = server.address() as AddressInfo;
  return {
    origin: `http://localhost:${port}`,
    down: () => {
      online = false;
      server.closeAllConnections();
    },
    up: () => {
      online = true;
    },
    close: () =>
      new Promise((done) => {
        server.close(() => {
          done();
        });
      }),
  };
}

/** Opens each page until the worker controls it, so the next answers pass through it. */
async function controlled(ctx: BrowserContext, origin: string): Promise<Page> {
  const tab = await ctx.newPage();
  await tab.goto(`${origin}/`);
  await tab.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  for (const path of Object.keys(PAGES)) {
    await tab.goto(`${origin}${path}`);
    await expect.poll(() => tab.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true); // prettier-ignore
    await tab.waitForLoadState("networkidle");
  }
  return tab;
}

const clock = (tab: Page) =>
  tab.evaluate(() => new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date())); // prettier-ignore

/** Each page offline: its own words, under the mark with the time it was seen. */
async function offlinePages(browser: Browser): Promise<void> {
  const s = await site("svg");
  const ctx = await browser.newContext();
  try {
    // The minutes the pages may have been kept in: from before the first to after the last.
    const before = await ctx.newPage();
    const seen = new Set([await clock(before)]);
    const tab = await controlled(ctx, s.origin);
    seen.add(await clock(tab));
    s.down();
    const words: Record<string, string> = {
      "/": 'data-box="next"',
      "/notify/schedule": "lanstage-sched",
      "/notify/news": "lanstage-news",
    };
    for (const [path, word] of Object.entries(words)) {
      await tab.goto(`${s.origin}${path}`);
      const mark = tab.locator(".lanstage-offline__title");
      await expect.poll(() => mark.textContent(), { message: path }).toMatch(/^Offline, showing \d\d:\d\d$/); // prettier-ignore
      expect(seen, path).toContain((await mark.textContent())?.slice(-5));
      expect(await tab.content(), path).toContain(word);
      // Its look came from the worker's copies too.
      expect(await tab.locator(".lanstage-offline").evaluate((e) => getComputedStyle(e).borderTopStyle), path).toBe("solid"); // prettier-ignore
    }
  } finally {
    await ctx.close();
    await s.close();
  }
}

const browsers: Record<string, Browser | undefined> = {};

describe("the app on the phone in a real browser", { timeout: 120_000 }, () => {
  beforeAll(async () => {
    browsers.chromium = await launch();
    // WebKit only where it is installed (the Playwright image); CI's runner may have none.
    browsers.webkit = await webkit.launch().catch(() => undefined);
  });
  afterAll(async () => {
    for (const b of Object.values(browsers)) await b?.close();
  });

  for (const icons of ["svg", "png"] as const) {
    it(`serves a valid manifest and makes the app installable, with ${icons} icons (Chromium)`, async (t) => {
      const browser = browsers.chromium;
      if (browser === undefined) return t.skip();
      const s = await site(icons);
      const ctx = await browser.newContext();
      try {
        const tab = await controlled(ctx, s.origin);
        await tab.goto(`${s.origin}/`);
        const cdp = await ctx.newCDPSession(tab);
        const { errors, data } = (await cdp.send("Page.getAppManifest")) as { errors: unknown[]; data?: string }; // prettier-ignore
        expect(errors).toEqual([]);
        expect(JSON.parse(data ?? "{}")).toMatchObject({ name: "Demo Event", scope: "/", start_url: "/" }); // prettier-ignore
        const { installabilityErrors } = (await cdp.send("Page.getInstallabilityErrors")) as { installabilityErrors: { errorId: string }[] }; // prettier-ignore
        // A test's browser context is off the record, which no real phone's is.
        expect(installabilityErrors.map((e) => e.errorId).filter((id) => id !== "in-incognito")).toEqual([]); // prettier-ignore
      } finally {
        await ctx.close();
        await s.close();
      }
    });
  }

  for (const name of ["chromium", "webkit"]) {
    it(`opens Now, the schedule and the news without a network, with their time (${name})`, async (t) => {
      const browser = browsers[name];
      if (browser === undefined) return t.skip();
      await offlinePages(browser);
    });
  }

  it("drops the mark at the first read once the network is back, the page unchanged (Chromium)", async (t) => {
    const browser = browsers.chromium;
    if (browser === undefined) return t.skip();
    const s = await site("svg");
    const ctx = await browser.newContext();
    try {
      const tab = await controlled(ctx, s.origin);
      for (const [path, word] of [
        ["/", "[data-box=next]"],
        ["/notify/schedule", ".lanstage-sched"],
      ] as const) {
        s.down();
        await tab.goto(`${s.origin}${path}`);
        await expect
          .poll(() => tab.locator(".lanstage-offline").count(), { message: path })
          .toBe(1);
        s.up();
        // live.js reads the page again when it is shown, as when the phone is picked up again.
        await tab.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
        await expect
          .poll(() => tab.locator(".lanstage-offline").count(), { message: path })
          .toBe(0);
        expect(await tab.locator(word).count(), path).toBeGreaterThan(0);
      }
    } finally {
      await ctx.close();
      await s.close();
    }
  });

  it("leaves nothing personal behind once signed out (Chromium)", async (t) => {
    const browser = browsers.chromium;
    if (browser === undefined) return t.skip();
    const s = await site("svg");
    const ctx = await browser.newContext();
    try {
      const { hostname } = new URL(s.origin);
      await ctx.addCookies([{ name: "lanstage_session", value: "member", domain: hostname, path: "/" }]); // prettier-ignore
      const tab = await controlled(ctx, s.origin);
      const kept = () => tab.evaluate(async () => (await caches.open("lanstage-hub")).match("/").then((a) => a?.text() ?? "")); // prettier-ignore
      expect(await kept()).toContain('data-box="for-you"');
      await tab.evaluate(() => {
        localStorage.setItem("lanstage-alerts", JSON.stringify({ id: "s1", token: "t1", kind: "user" })); // prettier-ignore
      });
      // Sign out from More, as the menu's form does.
      await tab.evaluate(() => document.querySelector<HTMLFormElement>('form[action="/admin/sign-out"]')?.requestSubmit()); // prettier-ignore
      await tab.waitForURL(`${s.origin}/admin/sign-in`);
      const left = await tab.evaluate(async () => ({
        caches: await caches.keys(),
        storage: Object.keys(localStorage),
        workers: (await navigator.serviceWorker.getRegistrations()).length,
      }));
      // The sign-in page it lands on may run the old worker once more, which keeps admin's
      // offline page as a signed-out visitor gets it (lanstage-offline): nothing of the person.
      expect({ ...left, caches: left.caches.filter((c) => c !== "lanstage-offline") }).toEqual({
        caches: [],
        storage: [],
        workers: 0,
      });
      // Offline now, nothing answers Now: no copy of the person's page is left to show.
      s.down();
      await expect(tab.goto(`${s.origin}/`)).rejects.toThrow();
    } finally {
      await ctx.close();
      await s.close();
    }
  });
});
