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
function doc(rows: number, name = "Demo Event", head = "", current = "food"): string {
  const bar = hubBar({
    event: { name },
    current,
    flags: {},
    session: { rights: new Set(["agenda.crew.read"]) },
    signIn: "/admin/sign-in",
  });
  const body = Array.from({ length: rows }, (_, i) => `<p id="${i === rows - 1 ? "last" : `r${i}`}">Row ${i}</p>`).join(""); // prettier-ignore
  return `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>${css}</style>${head}</head><body class="lanstage-page lanstage-surface lanstage-surface--hub">${String(bar)}<main>${body}</main></body></html>`; // prettier-ignore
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

  it("sits at a phone's foot with its four tabs, and never covers the last row", async () => {
    const page = await open(PHONE, doc(60));
    try {
      const bar = await rect(page, ".lanstage-hubbar");
      expect(bar.bottom).toBe(PHONE.height);
      for (const id of ["now", "schedule", "games", "more"])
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

  // #1557 (more-390): while the sheet is open on a phone, More is the marked entry, not the page's.
  it("marks More, not the page's own entry, while its sheet is open on a phone", async () => {
    const page = await open(PHONE, doc(3, "Demo Event", "", "now"));
    const ink = (id: string) => page.locator(`.lanstage-hubbar [data-hub="${id}"]`).evaluate((e) => getComputedStyle(e).color); // prettier-ignore
    try {
      const [marked, plain] = [await ink("now"), await ink("schedule")];
      expect(marked).not.toBe(plain);
      expect(await ink("more")).toBe(plain);
      await page.focus('.lanstage-hubbar [data-hub="more"]');
      await page.keyboard.press("Enter");
      expect(await ink("more")).toBe(marked);
      expect(await ink("now")).toBe(plain);
      await page.keyboard.press("Escape");
      expect(await ink("now")).toBe(marked);
    } finally {
      await page.close();
    }
  });

  it("is one top row on a PC, with Food and Play in it and not in the sheet", async () => {
    const page = await open(DESK, doc(3, "A Very Long Event Name That Goes On And On Forever"));
    try {
      const head = await rect(page, ".lanstage-hubhead");
      const tops = new Set<number>();
      for (const id of ["now", "schedule", "games", "food", "play", "more"]) {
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

  it("draws its logo on the theme's plate, and without one as before", async () => {
    // The plate's custom properties as theming's tokens.css sets them (logo-plate.ts plateVars).
    const plate = "<style>:root { --lanstage-logo-plate: #f7f7f8; --lanstage-logo-plate-radius: 50%; --lanstage-logo-plate-padding: 0.25; --lanstage-logo-plate-aspect: 1; }</style>"; // prettier-ignore
    const logo = (page: Page) =>
      page.locator(".lanstage-hubhead__logo").evaluate((e) => {
        const s = getComputedStyle(e);
        const r = e.getBoundingClientRect();
        return { top: r.top, left: r.left, height: r.height, width: r.width, padding: s.paddingTop, background: s.backgroundColor, radius: s.borderTopLeftRadius }; // prettier-ignore
      });
    for (const viewport of [PHONE, DESK]) {
      const bare = await open(viewport, doc(3));
      const plated = await open(viewport, doc(3, "Demo Event", plate));
      try {
        const without = await logo(bare);
        // 2.5rem tall, in the middle of the header above its rule, at its start, as before.
        expect(without).toMatchObject({ height: 40, padding: "0px", background: "rgba(0, 0, 0, 0)" }); // prettier-ignore
        expect(without.top).toBe(viewport === PHONE ? 11.5 : 13.5);
        expect(without.left).toBe(viewport === PHONE ? 16 : 32);
        const withPlate = await logo(plated);
        // Padded by a quarter of its own height, square around it, on the plate's colour.
        expect(withPlate).toMatchObject({ height: 60, width: 60, padding: "10px", background: "rgb(247, 247, 248)", radius: "50%" }); // prettier-ignore
        expect(withPlate.left).toBe(without.left);
      } finally {
        await bare.close();
        await plated.close();
      }
    }
  });
});
