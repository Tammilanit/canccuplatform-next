/// <reference lib="dom" />
/**
 * The hub's one menu in Chromium (#1555): at a phone's foot and never over the page's last row,
 * in one top row on a PC, and More's sheet opened and closed with the keyboard alone, no script.
 */
import { readFileSync } from "node:fs";
import type { Page } from "playwright-core";
import { afterAll, describe, expect, it } from "vitest";
import { hubBar } from "../src/hub-bar.js";
import { launch } from "./chromium.js";

const browser = await launch();
const css = readFileSync(new URL("../ui.css", import.meta.url), "utf8");

const PHONE = { width: 390, height: 844 };
const DESK = { width: 1280, height: 800 };

/** A hub page with the bar and `rows` rows of content, the last one `#last`. */
function doc(rows: number, name = "Demo Event"): string {
  const bar = hubBar({
    event: { name },
    current: "food",
    flags: {},
    session: { rights: new Set(["agenda.crew.read"]) },
    signIn: "/admin/sign-in",
  });
  const body = Array.from({ length: rows }, (_, i) => `<p id="${i === rows - 1 ? "last" : `r${i}`}">Row ${i}</p>`).join(""); // prettier-ignore
  return `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>${css}</style></head><body class="lanstage-page lanstage-surface lanstage-surface--hub">${String(bar)}<main>${body}</main></body></html>`; // prettier-ignore
}

async function open(viewport: typeof PHONE, html: string): Promise<Page> {
  if (browser === undefined) throw new Error("the suite runs only with a browser");
  const page = await browser.newPage({ viewport, isMobile: viewport.width < 500, javaScriptEnabled: false }); // prettier-ignore
  await page.setContent(html);
  return page;
}

const shown = (page: Page, sel: string) => page.locator(sel).evaluate((e) => e.checkVisibility());
const rect = (page: Page, sel: string) => page.locator(sel).evaluate((e) => e.getBoundingClientRect().toJSON() as DOMRect); // prettier-ignore

describe.skipIf(browser === undefined)("the hub's menu in Chromium", { timeout: 30_000 }, () => {
  afterAll(async () => {
    await browser?.close();
  });

  it("sits at a phone's foot with Now, Games and More, and never covers the last row", async () => {
    const page = await open(PHONE, doc(60));
    try {
      const bar = await rect(page, ".lanstage-hubbar");
      expect(bar.bottom).toBe(PHONE.height);
      for (const id of ["now", "games", "more"])
        expect(await shown(page, `.lanstage-hubbar [data-hub="${id}"]`), id).toBe(true);
      for (const id of ["food", "play"])
        expect(await shown(page, `.lanstage-hubbar [data-hub="${id}"]`), id).toBe(false);
      await page.evaluate(() => {
        window.scrollTo(0, document.body.scrollHeight);
      });
      const last = await rect(page, "#last");
      expect(last.bottom).toBeLessThanOrEqual(bar.top);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(PHONE.width);
    } finally {
      await page.close();
    }
  });

  it("opens More's sheet above the bar from the keyboard, and closes it with Escape", async () => {
    const page = await open(PHONE, doc(3));
    try {
      await page.focus('.lanstage-hubbar [data-hub="more"]');
      await page.keyboard.press("Enter");
      expect(await shown(page, ".lanstage-hubmore")).toBe(true);
      const sheet = await rect(page, ".lanstage-hubmore");
      expect(sheet.bottom).toBeLessThanOrEqual((await rect(page, ".lanstage-hubbar")).top + 1);
      for (const id of ["food", "play", "privacy", "organiser", "sign_out"])
        expect(await shown(page, `.lanstage-hubmore [data-hub="${id}"]`), id).toBe(true);
      await page.keyboard.press("Escape");
      expect(await shown(page, ".lanstage-hubmore")).toBe(false);
    } finally {
      await page.close();
    }
  });

  it("is one top row on a PC, with Food and Play in it and not in the sheet", async () => {
    const page = await open(DESK, doc(3, "A Very Long Event Name That Goes On And On Forever"));
    try {
      const head = await rect(page, ".lanstage-hubhead");
      const tops = new Set<number>();
      for (const id of ["now", "games", "food", "play", "more"]) {
        const r = await rect(page, `.lanstage-hubbar [data-hub="${id}"]`);
        expect(r.bottom, id).toBeLessThanOrEqual(head.bottom);
        tops.add(Math.round(r.top));
      }
      expect(tops.size).toBe(1);
      await page.click('.lanstage-hubbar [data-hub="more"]');
      expect(await shown(page, '.lanstage-hubmore [data-hub="food"]')).toBe(false);
      expect(await shown(page, '.lanstage-hubmore [data-hub="privacy"]')).toBe(true);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(DESK.width);
    } finally {
      await page.close();
    }
  });
});
