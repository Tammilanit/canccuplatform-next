/// <reference lib="dom" />
/**
 * Reading a menu in Chromium (#789 items 1–3 and 15): pages chosen as thumbnails to reorder and
 * remove, "Add another page" up to six, the cost for the pages chosen; the upload bar, "Reading 3
 * pages…" and then the table; a read past the page's time limit with Try again; and the table's
 * rows added, deleted and merged in place.
 */
import { randomBytes } from "node:crypto";
import type pg from "pg";
import sharp from "sharp";
import type { Browser, Page } from "playwright-core";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "../src/settings.js";
import { HOSTS, serve, signedIn } from "./browser.js";
import type { Served } from "./browser.js";
import { launch } from "./chromium.js";
import { png } from "./images.js";
import { DATABASE_URL, TRUNCATE, freshDatabase, seedPizzerias, world } from "./helpers.js";
import type { World } from "./helpers.js";

const browser: Browser | undefined = DATABASE_URL === undefined ? undefined : await launch(HOSTS);

describe.skipIf(browser === undefined)("reading a menu in Chromium", { timeout: 60_000 }, () => {
  let pool: pg.Pool;
  let w: World;
  let s: Served;
  let pz: string;

  beforeAll(async () => {
    pool = await freshDatabase();
  });
  afterAll(async () => {
    await browser?.close();
    await pool.end();
  });
  beforeEach(async () => {
    await pool.query(TRUNCATE);
    w = await world(pool);
    w.setNow(new Date().toISOString());
    w.settings.set("demo", { ...DEFAULT_SETTINGS, ai_reader: true });
    ({ pz } = await seedPizzerias(w));
    await w.call("integrator", "PUT", "/api/pizza/reader/key", {
      api_key: "sk-ant-demo-key-0000wxyz",
    });
    s = await serve(w);
    return () => s.close();
  });

  /** Pages of different widths, so the order they reach the reader in shows. */
  const pages = (widths: number[]) =>
    Promise.all(
      widths.map(async (width, i) => ({
        name: `p${i + 1}.png`,
        mimeType: "image/png",
        buffer: await png(width, 300),
      })),
    );
  const open = async (width: number): Promise<Page> => {
    const context = await signedIn(browser as Browser, s, "organiser", width);
    const page = await context.newPage();
    await page.goto(`${s.origin}/pizza/crew/pizzerias/${pz}/read`);
    return page;
  };
  const rows = (page: Page) => page.locator("tbody[data-items] tr").count();

  it("shows the pages and their cost, the upload bar, Reading 3 pages, then the table", async () => {
    let release!: () => void;
    w.reader.hold = new Promise<void>((ok) => (release = ok));
    const page = await open(1280);
    await page.locator(".pizza-drop__input").setInputFiles(await pages([410, 420, 430]));
    await expect.poll(() => page.locator("[data-thumbs] li").count()).toBe(3);
    await page.getByText("About $0.0045 for 3 pages").waitFor();
    await page.getByRole("button", { name: "Read the photos" }).click();
    await page.locator("progress.pizza-progress__bar").waitFor();
    await page.getByText("Reading 3 pages (about 30 s)…").waitFor();
    expect(page.url()).toContain("/read");
    release();
    await page.getByText("Read 11 items · check them first").waitFor();
    expect(w.reader.menuCalls).toEqual([3]);
    expect(w.reader.sent.map((x) => x.width)).toEqual([410, 420, 430]);
    await page.context().close();
  });

  it("offers Add another page on a phone after the first, up to 6, and reads them in the order set", async () => {
    const page = await open(390);
    const add = page.getByRole("button", { name: "Add another page" });
    expect(await add.isVisible()).toBe(false);
    await page.locator("input[capture]").setInputFiles(await pages([410]));
    await add.waitFor();
    await page.locator(".pizza-saved input").setInputFiles(await pages([420, 430, 440, 450]));
    await expect.poll(() => page.locator("[data-thumbs] li").count()).toBe(5);
    await page.locator("input[capture]").setInputFiles(await pages([460]));
    await expect.poll(() => page.locator("[data-thumbs] li").count()).toBe(6);
    expect(await add.isVisible()).toBe(false);
    // Move the second page up, remove the last one.
    await page.locator("[data-thumbs] li").nth(1).getByRole("button", { name: "Move up" }).click();
    await page.locator("[data-thumbs] li").nth(5).getByRole("button", { name: "Remove" }).click();
    await page.getByText("About $0.0075 for 5 pages").waitFor();
    await page.getByRole("button", { name: "Read the photos" }).click();
    await page.getByText("Read 11 items · check them first").waitFor();
    expect(w.reader.sent.map((x) => x.width)).toEqual([420, 410, 430, 440, 450]);
    await page.context().close();
  });

  it("says a read past the page's time limit took too long, with Try again", async () => {
    w.reader.hold = new Promise<void>(() => undefined);
    const page = await open(1280);
    await page.locator(".pizza-drop__input").setInputFiles(await pages([410]));
    // The page's limit is the reader's 50 s and 10 s more; shortened here to keep the test short.
    await page.locator("form[data-pages]").evaluate((f) => {
      f.setAttribute("data-timeouts", "1500,1500,1500,1500,1500,1500");
    });
    await page.getByRole("button", { name: "Read the photos" }).click();
    await page.getByText("The read is taking too long. Try again, or type the menu.").waitFor();
    await page.getByRole("button", { name: "Try again" }).waitFor();
    expect(await page.getByRole("button", { name: "Try again" }).isEnabled()).toBe(true);
    await page.context().close();
  });

  it("says an upload that stops sending took too long, with Try again", async () => {
    const page = await open(1280);
    // A connection that stalls mid-upload: one progress event, then neither an end nor an error.
    await page.evaluate(() => {
      class Stalled {
        upload: { onprogress?: (e: object) => void } = {};
        open(): void {}
        setRequestHeader(): void {}
        abort(): void {}
        getResponseHeader(): null {
          return null;
        }
        send(): void {
          setTimeout(
            () => this.upload.onprogress?.({ lengthComputable: true, loaded: 1, total: 9 }),
            50,
          );
        }
      }
      (window as unknown as { XMLHttpRequest: unknown }).XMLHttpRequest = Stalled;
    });
    await page.locator(".pizza-drop__input").setInputFiles(await pages([410]));
    await page.locator("form[data-pages]").evaluate((f) => {
      f.setAttribute("data-timeouts", "1500,1500,1500,1500,1500,1500");
    });
    await page.getByRole("button", { name: "Read the photos" }).click();
    await page.getByText("The read is taking too long. Try again, or type the menu.").waitFor();
    expect(await page.getByRole("button", { name: "Try again" }).isEnabled()).toBe(true);
    await page.context().close();
  });

  it("shows a page the server answered instead of its steps with that page's theme", async () => {
    const page = await open(1280);
    // The swapped-in page keeps this page's CSP, which refuses the new page's nonce.
    const action = await page
      .locator("form[data-pages]")
      .evaluate((f) => (f as HTMLFormElement).action);
    await page.route(action, (route) =>
      route.request().method() === "POST"
        ? route.fulfill({
            status: 400,
            contentType: "text/html; charset=utf-8",
            body: `<!doctype html><html><head><style nonce="AAAAAAAAAAAAAAAAAAAAAA==">body { background-color: rgb(1, 2, 3); }</style></head><body><p>Refused page</p></body></html>`,
          })
        : route.continue(),
    );
    await page.locator(".pizza-drop__input").setInputFiles(await pages([410]));
    await page.getByRole("button", { name: "Read the photos" }).click();
    await page.getByText("Refused page").waitFor();
    expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe(
      "rgb(1, 2, 3)",
    );
    await page.context().close();
  });

  it("counts the page's time limit from the end of the upload, so slow Wi-Fi is not a slow read", async () => {
    const page = await open(1280);
    // Noise does not compress: seconds to send at 100 kB/s, well past the 1.5 s limit.
    const noise = await sharp(randomBytes(1200 * 1200 * 3), {
      raw: { width: 1200, height: 1200, channels: 3 },
    })
      .png()
      .toBuffer();
    await page
      .locator(".pizza-drop__input")
      .setInputFiles([{ name: "p1.png", mimeType: "image/png", buffer: noise }]);
    await page.locator("form[data-pages]").evaluate((f) => {
      f.setAttribute("data-timeouts", "1500,1500,1500,1500,1500,1500");
    });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Network.emulateNetworkConditions", {
      offline: false,
      latency: 0,
      downloadThroughput: -1,
      uploadThroughput: 100_000,
    });
    const started = Date.now();
    await page.getByRole("button", { name: "Read the photos" }).click();
    const outcome = page.getByText(/Read 9 items · check them first|The read is taking too long/);
    await outcome.waitFor({ timeout: 40_000 });
    expect(await outcome.textContent()).toContain("Read 9 items");
    // The upload itself took longer than the limit: only its end started the clock.
    expect(Date.now() - started).toBeGreaterThan(1500);
    await page.context().close();
  });

  it("goes to sign-in, as without the script, when the session ended before the read", async () => {
    const page = await open(1280);
    await page.locator(".pizza-drop__input").setInputFiles(await pages([410]));
    await page.context().clearCookies();
    await page.getByRole("button", { name: "Read the photos" }).click();
    await page.waitForURL(/\/admin\/sign-in\?next=/);
    expect(w.reader.menuCalls).toEqual([]);
    await page.context().close();
  });

  it("stops Add a row at the rows its form carries, and lets it add again after a delete", async () => {
    const page = await open(1280);
    await page.locator(".pizza-drop__input").setInputFiles(await pages([410]));
    await page.getByRole("button", { name: "Read the photos" }).click();
    await page.getByText("Read 9 items · check them first").waitFor();
    // The form carries 300 rows; one more than the read's own here keeps the test short.
    await page.locator("form[data-menu-table]").evaluate((f) => {
      f.setAttribute("data-max-rows", String(f.querySelectorAll("tr[data-row]").length + 1));
    });
    const add = page.getByRole("button", { name: "Add a row" });
    await add.click();
    expect(await rows(page)).toBe(10);
    expect(await add.isDisabled()).toBe(true);
    await page.getByText("A table holds at most 300 rows").waitFor();
    await page
      .locator("tbody[data-items] tr")
      .first()
      .getByRole("button", { name: "Delete" })
      .click();
    expect(await add.isEnabled()).toBe(true);
    expect(await page.getByText("A table holds at most 300 rows").isHidden()).toBe(true);
    await page.context().close();
  });

  it("adds, deletes and merges the table's rows in place, and checks the import", async () => {
    const page = await open(1280);
    await page.locator(".pizza-drop__input").setInputFiles(await pages([410]));
    await page.getByRole("button", { name: "Read the photos" }).click();
    await page.getByText("Read 9 items · check them first").waitFor();
    const url = page.url();
    expect(await rows(page)).toBe(9);
    await page.getByRole("button", { name: "Add a row" }).click();
    expect(await rows(page)).toBe(10);
    await page.locator("tbody[data-items] tr").last().locator('input[name$="[number]"]').fill("99");
    await page
      .locator("tbody[data-items] tr")
      .last()
      .locator('input[name$="[name]"]')
      .fill("Demo Uusi");
    await page
      .locator("tbody[data-items] tr")
      .first()
      .getByRole("button", { name: "Delete" })
      .click();
    expect(await rows(page)).toBe(9);
    // Merge the (now) second row into the first: the first keeps its own values.
    await page
      .locator("tbody[data-items] tr")
      .nth(1)
      .getByRole("button", { name: "Merge into the row above" })
      .click();
    expect(await rows(page)).toBe(8);
    expect(page.url()).toBe(url);
    await page.getByRole("button", { name: "Check the import" }).click();
    await page.getByRole("button", { name: "Apply" }).waitFor();
    const csv = await page.locator("textarea[name=csv]").first().inputValue();
    expect(csv).toContain("Demo Uusi");
    expect(csv).not.toContain("Demo Margherita");
    expect(csv).not.toContain("Demo Hawaii");
    expect(csv).toContain("Demo Kinkku");
    await page.context().close();
  });
});
