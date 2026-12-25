/// <reference lib="dom" />
/**
 * The superadmin hostname's sign-in on a phone (#1589): the platform's poster is a short name and
 * one line, so its card follows it directly instead of sitting at the foot of the window under a
 * large gap, as an event's front door does under its taller poster.
 */
import { readFileSync } from "node:fs";
import type { Page } from "playwright-core";
import { afterAll, describe, expect, it } from "vitest";
import { html } from "../src/html.js";
import { frontPage } from "../src/shell.js";
import { launch } from "./chromium.js";

const browser = await launch();
const css = readFileSync(new URL("../ui.css", import.meta.url), "utf8");

const CARD = html`<p class="lanstage-overline">Platform</p><h1>Superadmin sign-in</h1><p>For the platform's superadmins.</p><form><button class="lanstage-button lanstage-button--primary lanstage-button--lg lanstage-button--block">Continue with Discord</button></form>`;

async function render(width: number, height: number, platform: boolean): Promise<Page> {
  if (browser === undefined) throw new Error("the suite runs only with a browser");
  const doc = String(
    frontPage({ title: "Sign in", card: CARD, platform, privacy: "/notify/privacy" }),
  )
    .replace(/<link rel="stylesheet"[^>]*>/g, "")
    .replace("</head>", `<style>${css}</style></head>`)
    .replace(/<script[^>]*><\/script>/g, "");
  const page = await browser.newPage({ viewport: { width, height } });
  await page.setContent(doc);
  return page;
}

/** The gap between the poster's foot and the card's top, in CSS pixels. */
async function gap(page: Page): Promise<number> {
  return page.evaluate(() => {
    const box = (selector: string): DOMRect => {
      const found = document.querySelector(selector);
      if (found === null) throw new Error(`no ${selector} on the page`);
      return found.getBoundingClientRect();
    };
    return box(".lanstage-front__card").top - box(".lanstage-poster").bottom;
  });
}

afterAll(async () => {
  await browser?.close();
});

describe.skipIf(browser === undefined)("the platform's front door on a phone", () => {
  it("puts the card right under the name, not at the window's foot", async () => {
    const page = await render(390, 844, true);
    // The front's own row gap (2rem) and no more.
    expect(await gap(page)).toBeLessThanOrEqual(33);
    await page.close();
  });

  it("leaves the organisers' front door as it is: its card still at the foot", async () => {
    const page = await render(390, 844, false);
    expect(await gap(page)).toBeGreaterThan(100);
    await page.close();
  });
});
