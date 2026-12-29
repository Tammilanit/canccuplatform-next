/// <reference lib="dom" />
/**
 * The undo bar and the in-page question in Chromium (#1603): a removal's request kept for 10 s
 * and dropped by Undo, the count held by focus and pointer, sent at once when the page goes or
 * another change comes, a refusal shown; a way back called on Undo; the question's order, focus
 * and answers; both readable in each look.
 */
import { readFileSync } from "node:fs";
import type { Page } from "playwright-core";
import { afterAll, describe, expect, it } from "vitest";
import { contrastProblems } from "../src/contrast-check.js";
import { undoBar } from "../src/undo.js";
import { launch } from "./chromium.js";

const browser = await launch();
const css = readFileSync(new URL("../ui.css", import.meta.url), "utf8");
const script = readFileSync(new URL("../undo.js", import.meta.url), "utf8");

const BODY = `<main class="lanstage-main"><h1>Run of show</h1>
  <ul><li id="quiz" style="display:flex">Quiz night <form method="post" action="/items/quiz/remove" data-lanstage-undo data-undo-text='"Quiz night" removed' data-undo-hide="#quiz"><input type="hidden" name="revision" value="3"><button>Remove</button></form></li>
  <li id="pizza">Pizza <form id="other" method="post" action="/items/pizza/edit"><button>Save</button></form></li></ul>
  <form id="unbind" method="post" action="/guild/unbind" data-lanstage-ask data-ask-title="Unbind the server?" data-ask-follows="The bot leaves the server." data-ask-loss="Its posts are deleted. This can't be undone." data-ask-act="Unbind the server" data-ask-keep="Keep it"><button>Unbind</button></form>
</main>`;

/** A page with the script (after `init`), whose requests are recorded and answered with `status`. */
async function open(
  look = "dark",
  status = 200,
  body = BODY,
  init?: () => void,
): Promise<{ page: Page; sent: string[] }> {
  if (browser === undefined) throw new Error("the suite runs only with a browser");
  const page = await browser.newPage({ viewport: { width: 390, height: 800 } });
  await page.clock.install();
  if (init) await page.addInitScript(init);
  const sent: string[] = [];
  await page.route("http://demo.test/**", async (route) => {
    const r = route.request();
    if (r.method() === "GET" && new URL(r.url()).pathname === "/") {
      return route.fulfill({
        contentType: "text/html",
        body: `<!doctype html><html data-lanstage-look="${look}"><head><meta charset="utf-8"><style>${css}</style></head><body class="lanstage-page">${body}<script>${script}</script></body></html>`,
      });
    }
    sent.push(`${r.method()} ${new URL(r.url()).pathname} ${r.postData() ?? ""}`.trim());
    return route.fulfill({
      status,
      contentType: "application/json",
      body:
        status === 200
          ? "{}"
          : '{"error":{"code":"undo_stale","message":"Demo Crew changed it since."}}',
    });
  });
  await page.goto("http://demo.test/");
  return { page, sent };
}

declare global {
  interface Window {
    lanstageUndo: { offer(o: object): void };
  }
}

const barText = (page: Page) => page.locator(".lanstage-undo").last().innerText();

// The file's first test also opens the first page of a newly started Chromium, which took over
// 5 s on a busy CI machine while the browser files ran side by side (#1713); the test itself takes
// about 0.2 s. The other browser suites have the same limit.
const LIMIT = { timeout: 30_000 };

describe.skipIf(browser === undefined)("undo bar and in-page question (#1603)", LIMIT, () => {
  afterAll(async () => browser?.close());

  it("keeps a removal's request 10 s, then sends it once", async () => {
    const { page, sent } = await open();
    await page.click("#quiz button");
    expect(await page.locator("#quiz").isHidden()).toBe(true);
    expect(await page.getByRole("status").innerText()).toBe('"Quiz night" removed');
    expect(await page.locator(".lanstage-undo__button").innerText()).toBe("Undo · 10 s");
    await page.clock.runFor(9000);
    expect(sent).toEqual([]);
    expect(await page.locator(".lanstage-undo__button").innerText()).toBe("Undo · 1 s");
    await page.clock.runFor(1500);
    await expect.poll(() => sent).toEqual(["POST /items/quiz/remove revision=3"]);
    await page.clock.runFor(20000);
    expect(sent).toHaveLength(1);
    expect(await page.locator(".lanstage-undo__button").count()).toBe(0);
  });

  it("drops the request on Undo and shows the thing again", async () => {
    const { page, sent } = await open();
    await page.click("#quiz button");
    await page.clock.runFor(3000);
    await page.click(".lanstage-undo__button");
    expect(await page.locator("#quiz").isVisible()).toBe(true);
    expect(await barText(page)).toBe("Undone.");
    await page.clock.runFor(30000);
    expect(sent).toEqual([]);
  });

  it("stops the count while the bar has focus or the pointer", async () => {
    const { page, sent } = await open();
    await page.click("#quiz button");
    await page.focus(".lanstage-undo__button");
    await page.clock.runFor(30000);
    expect(sent).toEqual([]);
    expect(await page.locator(".lanstage-undo__button").innerText()).toBe("Undo · 10 s");
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.hover(".lanstage-undo");
    await page.clock.runFor(30000);
    expect(sent).toEqual([]);
    await page.mouse.move(5, 5);
    await page.clock.runFor(10500);
    await expect.poll(() => sent).toHaveLength(1);
  });

  it("sends the waiting request first when the page goes or another change comes", async () => {
    const { page, sent } = await open();
    await page.click("#quiz button");
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pagehide")));
    await expect.poll(() => sent).toEqual(["POST /items/quiz/remove revision=3"]);

    const second = await open();
    await second.page.click("#quiz button");
    await second.page.click("#other button");
    await expect
      .poll(() => second.sent)
      .toEqual(["POST /items/quiz/remove revision=3", "POST /items/pizza/edit"]);
  });

  it("shows a refusal and the thing again", async () => {
    const { page } = await open("dark", 409);
    await page.click("#quiz button");
    await page.clock.runFor(10500);
    await expect.poll(() => barText(page)).toBe("Couldn't do that: Demo Crew changed it since.");
    expect(await page.locator("#quiz").isVisible()).toBe(true);
  });

  it("calls the way back on Undo", async () => {
    const { page, sent } = await open();
    await page.evaluate(() => {
      window.lanstageUndo.offer({
        text: "Frozen",
        back: { url: "/api/screen/pin", method: "PUT", body: "{}" },
      });
    });
    await page.click(".lanstage-undo__button");
    await expect.poll(() => sent).toEqual(["PUT /api/screen/pin {}"]);
    await page.clock.runFor(30000);
    expect(sent).toHaveLength(1);
  });

  it("a server-drawn way back counts and calls it", async () => {
    const { page, sent } = await open(
      "dark",
      200,
      `<main><h1>Statistics</h1><div data-lanstage-undo-bar data-undo-back="/api/bot/stats/since" data-undo-method="DELETE">Statistics reset</div></main>`,
    );
    // Said once the empty live region has been drawn (#1650).
    await expect.poll(() => page.getByRole("status").innerText()).toBe("Statistics reset");
    await page.click(".lanstage-undo__button");
    await expect.poll(() => sent).toEqual(["DELETE /api/bot/stats/since"]);
  });

  it("draws the page again after Undo when the server-drawn bar asks (Games' ignore)", async () => {
    // The bar as Games' crew page draws it after an ignore (games pages-crew.test.ts holds it).
    const bar = undoBar({
      text: "Pixel Painter ignored",
      url: "/games/crew/games/g1/unignore",
      strip: "ignored",
      reload: true,
    });
    const { page, sent } = await open("dark", 200, `<main><h1>Games</h1>${String(bar)}</main>`);
    await page.goto("http://demo.test/?ignored=g1");
    expect(page.url()).toBe("http://demo.test/");
    const reloaded = page.waitForRequest("http://demo.test/", { timeout: 5000 });
    await page.click(".lanstage-undo__button");
    await expect.poll(() => sent).toEqual(["POST /games/crew/games/g1/unignore"]);
    await reloaded;
  });

  it("asks on the page: order, focus on keep, and each answer", async () => {
    const { page, sent } = await open();
    await page.click("#unbind button");
    const panel = page.locator(".lanstage-ask");
    expect(await panel.locator("h2, p, button").allInnerTexts()).toEqual([
      "Unbind the server?",
      "The bot leaves the server.",
      "Its posts are deleted. This can't be undone.",
      "Unbind the server",
      "Keep it",
    ]);
    expect(await page.evaluate(() => document.activeElement?.textContent)).toBe("Keep it");
    await page.keyboard.press("Enter");
    expect(await panel.count()).toBe(0);
    await page.click("#unbind button");
    await page.keyboard.press("Escape");
    expect(await panel.count()).toBe(0);
    expect(sent).toEqual([]);
    await page.click("#unbind button");
    const navigated = page.waitForRequest("http://demo.test/guild/unbind");
    await page.getByRole("button", { name: "Unbind the server" }).click();
    await navigated;
  });

  /** Says the page is hidden or shown again, as a phone that locks or an app switch does. */
  const visibility = (page: Page, state: "hidden" | "visible") =>
    page.evaluate((s) => {
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => s });
      document.dispatchEvent(new Event("visibilitychange"));
    }, state);

  it("after a flush on hiding, the page goes on to `next` when it is shown again (#1650)", async () => {
    const { page, sent } = await open(
      "dark",
      200,
      BODY.replace('data-undo-hide="#quiz"', 'data-undo-hide="main" data-undo-next="/day"'),
    );
    await page.click("#quiz button");
    await visibility(page, "hidden");
    await expect.poll(() => sent).toEqual(["POST /items/quiz/remove revision=3"]);
    const went = page.waitForRequest("http://demo.test/day", { timeout: 5000 });
    await visibility(page, "visible");
    await went;
  });

  it("after a flush on hiding, a form with no `next` is drawn again when shown (#1650)", async () => {
    const { page, sent } = await open();
    await page.click("#quiz button");
    await visibility(page, "hidden");
    await expect.poll(() => sent).toHaveLength(1);
    const reloaded = page.waitForRequest("http://demo.test/", { timeout: 5000 });
    await visibility(page, "visible");
    await reloaded;
  });

  it("a page-only change is not drawn again after hiding (#1650)", async () => {
    const { page } = await open();
    await page.evaluate(() => {
      Object.assign(window, { kept: "yes" });
      window.lanstageUndo.offer({ text: "Item removed", undo: () => undefined });
    });
    await visibility(page, "hidden");
    await visibility(page, "visible");
    await page.clock.runFor(2000);
    expect(await page.evaluate(() => (window as unknown as { kept?: string }).kept)).toBe("yes");
  });

  it("focus on the hidden Remove goes to the bar; Tab reaches Undo; the count runs (#1650)", async () => {
    const { page } = await open();
    await page.focus("#quiz button");
    await page.keyboard.press("Enter");
    expect(await page.evaluate(() => document.activeElement?.closest(".lanstage-undo") !== null)).toBe(true); // prettier-ignore
    await page.clock.runFor(3000);
    expect(await page.locator(".lanstage-undo__button").innerText()).toBe("Undo · 7 s");
    await page.keyboard.press("Tab");
    expect(await page.evaluate(() => document.activeElement?.className)).toBe("lanstage-undo__button"); // prettier-ignore
  });

  it("says each bar in a live region that is on the page from the start (#1650)", async () => {
    const { page } = await open();
    const live = page.getByRole("status");
    expect(await live.count()).toBe(1);
    expect(await live.textContent()).toBe("");
    await page.click("#quiz button");
    expect(await live.textContent()).toBe('"Quiz night" removed');
    await page.click(".lanstage-undo__button");
    expect(await live.textContent()).toBe("Undone.");
    expect(await page.locator(".lanstage-undo [role], .lanstage-undo [aria-live]").count()).toBe(0);
  });

  it("a bar drawn in the page waits until the empty live region was drawn (#1650)", async () => {
    // What the status holds each time the page changes, from before undo.js runs.
    const watch = () => {
      const seen: string[] = [];
      Object.assign(window, { seen });
      new MutationObserver(() => {
        const said = document.querySelector('[role="status"]')?.textContent;
        if (said !== undefined && said !== seen.at(-1)) seen.push(said);
      }).observe(document, { childList: true, subtree: true, characterData: true });
    };
    const bar = `<main><h1>Statistics</h1><div data-lanstage-undo-bar data-undo-back="/api/bot/stats/since">Statistics reset</div></main>`;
    const { page } = await open("dark", 200, bar, watch);
    await expect.poll(() => page.evaluate(() => (window as unknown as { seen: string[] }).seen)).toEqual(["", "Statistics reset"]); // prettier-ignore
  });

  it("the bar lies above a page's scrim (#1650)", async () => {
    const scrim = '<div style="position:fixed;inset:0;z-index:50;background:#0008"></div>';
    const { page } = await open("dark", 200, BODY + scrim);
    await page.locator("#quiz button").dispatchEvent("click");
    const top = await page.evaluate(() => {
      const r = document.querySelector(".lanstage-undo__button")?.getBoundingClientRect();
      if (r === undefined) return "no bar";
      return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.className;
    });
    expect(top).toBe("lanstage-undo__button");
  });

  it("sends at once when its time to reach the server falls within the wait (#1650)", async () => {
    const { page, sent } = await open("dark", 200, BODY.replace("data-lanstage-undo ", 'data-lanstage-undo data-undo-by="12" ')); // prettier-ignore
    await page.click("#quiz button");
    await expect.poll(() => sent).toEqual(["POST /items/quiz/remove revision=3"]);
  });

  it("a held bar still sends in time to reach the server (#1650)", async () => {
    const { page, sent } = await open("dark", 200, BODY.replace("data-lanstage-undo ", 'data-lanstage-undo data-undo-by="20" ')); // prettier-ignore
    await page.click("#quiz button");
    await page.focus(".lanstage-undo__button");
    await page.clock.runFor(15000);
    expect(sent).toEqual([]);
    await page.clock.runFor(2500);
    await expect.poll(() => sent).toEqual(["POST /items/quiz/remove revision=3"]);
  });

  for (const look of ["dark", "light", "contrast"]) {
    it(`bar and question are readable in ${look}`, async () => {
      const { page } = await open(look);
      await page.click("#quiz button");
      await page.click("#unbind button");
      expect(await page.evaluate(contrastProblems, look === "contrast" ? 7 : 4.5)).toEqual([]);
    });
  }
});
