/// <reference lib="dom" />
/**
 * Finding a page or a setting in Chromium (#1605): the menu's field asks admin's find as it is
 * typed and lists what it answers in place of the pages; arrows and Enter open a result, `/` moves
 * to the field (opening More on a phone), and nothing found says so with the menu left in view.
 */
import { readFileSync } from "node:fs";
import type { Page } from "playwright-core";
import { afterAll, describe, expect, it } from "vitest";
import { contrastProblems } from "../src/contrast-check.js";
import { html } from "../src/html.js";
import { shellPage, type EventInfo } from "../src/shell.js";
import { launch } from "./chromium.js";

const browser = await launch();
const css = readFileSync(new URL("../ui.css", import.meta.url), "utf8");
const script = readFileSync(new URL("../find.js", import.meta.url), "utf8");

const EVENT: EventInfo = {
  name: "Demo Event",
  status: "live",
  timeZone: "UTC",
  startsAt: "2026-03-14T08:00:00Z",
  endsAt: "2026-03-15T16:00:00Z",
  venue: "Demo Venue",
};
const RIGHTS = new Set(["admin.settings.read", "agenda.items.write", "theming.theme.write"]);
const WIFI = [
  {
    label: "Wi-Fi name and password",
    where: "Settings › Venue",
    href: "/admin/settings/admin#lanstage-field-wifi",
  },
  {
    label: "Wi-Fi on the welcome page",
    where: "Screen studio › Welcome",
    href: "/admin/screen/#welcome",
  },
];

/** The shell at `width`, admin's find answering WIFI for "wifi" and nothing else. */
async function open(width: number, look = "dark"): Promise<{ page: Page; asked: string[] }> {
  if (browser === undefined) throw new Error("the suite runs only with a browser");
  const doc = String(
    shellPage({
      title: "Run of show",
      description: "What happens when.",
      body: html`<p><input id="other" aria-label="Other field"></p>`,
      event: EVENT,
      now: new Date("2026-03-14T18:02:00Z"),
      logoUrl: "data:image/gif;base64,R0lGODlhAQABAAAAACw=",
      session: { userName: "Demo Organiser", rights: RIGHTS, look: null },
    }),
  )
    .replace(/<link rel="stylesheet"[^>]*>/, `<style>${css}</style>`)
    .replace(/<script[^>]*><\/script>/g, "")
    .replace(/<html[^>]*>/, `<html lang="en" data-lanstage-look="${look}">`)
    .replace("</body>", `<script>${script}</script></body>`);
  const page = await browser.newPage({ viewport: { width, height: 800 } });
  const asked: string[] = [];
  await page.route("http://demo.test/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/") return route.fulfill({ contentType: "text/html", body: doc });
    if (url.pathname === "/api/admin/find") {
      const q = url.searchParams.get("q") ?? "";
      asked.push(q);
      return route.fulfill({
        contentType: "application/json",
        body: JSON.stringify({ results: q.toLowerCase() === "wifi" ? WIFI : [] }),
      });
    }
    return route.fulfill({ contentType: "text/html", body: `<p id="opened">${url.href}</p>` });
  });
  await page.goto("http://demo.test/");
  return { page, asked };
}

const FIELD = ".lanstage-find__input";
const shown = (page: Page, sel: string) => page.locator(sel).isVisible();

describe.skipIf(browser === undefined)("finding a page or a setting (#1605)", () => {
  afterAll(async () => {
    await browser?.close();
  });

  it("lists what admin finds in place of the menu's pages, with where each is", async () => {
    const { page, asked } = await open(1280);
    await page.locator(FIELD).fill("wifi");
    await page.locator(".lanstage-find__list li").first().waitFor();
    const rows = await page.locator(".lanstage-find__list li").evaluateAll((lis) =>
      lis.map((li) => ({
        label: li.querySelector(".lanstage-find__label")?.textContent,
        where: li.querySelector(".lanstage-find__where")?.textContent,
        href: li.querySelector("a")?.getAttribute("href"),
      })),
    );
    expect(rows).toEqual(WIFI);
    expect(asked).toEqual(["wifi"]);
    expect(await page.locator(FIELD).getAttribute("aria-expanded")).toBe("true");
    expect(await page.locator(".lanstage-menu__group").first().isVisible()).toBe(false);
    // Emptied, the menu's pages come back.
    await page.locator(FIELD).fill("");
    expect(await shown(page, ".lanstage-find__list")).toBe(false);
    expect(await page.locator(".lanstage-menu__group").first().isVisible()).toBe(true);
    await page.close();
  });

  it("moves with the arrows and opens the picked result with Enter", async () => {
    const { page } = await open(1280);
    await page.locator(FIELD).fill("wifi");
    await page.locator(".lanstage-find__list li").first().waitFor();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowDown");
    const second = page.locator(".lanstage-find__list li").nth(1);
    expect(await second.getAttribute("aria-selected")).toBe("true");
    expect(await page.locator(FIELD).getAttribute("aria-activedescendant")).toBe(
      await second.getAttribute("id"),
    );
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("Enter");
    await page.locator("#opened").waitFor();
    expect(page.url()).toBe("http://demo.test/admin/settings/admin#lanstage-field-wifi");
    await page.close();
  });

  it("opens the first result with Enter when none is picked", async () => {
    const { page } = await open(1280);
    await page.locator(FIELD).fill("wifi");
    await page.locator(".lanstage-find__list li").first().waitFor();
    await page.keyboard.press("Enter");
    await page.locator("#opened").waitFor();
    expect(page.url()).toBe("http://demo.test/admin/settings/admin#lanstage-field-wifi");
    await page.close();
  });

  it("says nothing was found and leaves the menu in view", async () => {
    const { page } = await open(1280);
    await page.locator(FIELD).fill("zzqx");
    await page.locator(".lanstage-find__none").waitFor();
    expect(await page.locator(".lanstage-find__none").textContent()).toBe(
      "Nothing found for “zzqx”. Pick from the menu below.",
    );
    expect(await shown(page, ".lanstage-find__list")).toBe(false);
    expect(await page.locator(".lanstage-menu__group").first().isVisible()).toBe(true);
    expect(await page.locator(FIELD).getAttribute("aria-expanded")).toBe("false");
    await page.close();
  });

  it("moves to the field with / on a PC, but not while another field is typed in", async () => {
    const { page } = await open(1280);
    await page.locator("main").click();
    await page.keyboard.press("/");
    expect(await page.evaluate(() => document.activeElement?.className)).toContain(
      "lanstage-find__input",
    );
    expect(await page.locator(FIELD).inputValue()).toBe("");
    await page.locator("#other").focus();
    await page.keyboard.press("/");
    expect(await page.locator("#other").inputValue()).toBe("/");
    await page.close();
  });

  it("opens More on a phone for /, with the field at its top", async () => {
    const { page } = await open(390);
    expect(await shown(page, FIELD)).toBe(false);
    await page.keyboard.press("/");
    expect(await shown(page, FIELD)).toBe(true);
    expect(await page.evaluate(() => document.activeElement?.className)).toContain(
      "lanstage-find__input",
    );
    const [title, field, group] = await Promise.all(
      [".lanstage-menu__title", FIELD, ".lanstage-menu__group:not(.lanstage-menu__group--bar)"].map(
        (s) => page.locator(s).first().boundingBox(),
      ),
    );
    if (!title || !field || !group) throw new Error("More's title, field or pages not drawn");
    expect(title.y).toBeLessThan(field.y);
    expect(field.y + field.height).toBeLessThanOrEqual(group.y);
    await page.close();
  });

  it("asks once for the last thing typed, so an older answer never shows", async () => {
    const { page, asked } = await open(1280);
    await page.locator(FIELD).pressSequentially("wifi", { delay: 10 });
    await page.locator(".lanstage-find__list li").first().waitFor();
    expect(asked.at(-1)).toBe("wifi");
    expect(asked.length).toBeLessThanOrEqual(2);
    await page.close();
  });

  it.each(["dark", "light", "contrast"])("reads in the %s look", async (look) => {
    const { page } = await open(390, look);
    await page.keyboard.press("/");
    await page.locator(FIELD).fill("wifi");
    await page.locator(".lanstage-find__list li").first().waitFor();
    await page.keyboard.press("ArrowDown");
    const ratio = look === "contrast" ? 7 : 4.5;
    expect(await page.evaluate(contrastProblems, ratio)).toEqual([]);
    await page.locator(FIELD).fill("zzqx");
    await page.locator(".lanstage-find__none").waitFor();
    expect(await page.evaluate(contrastProblems, ratio)).toEqual([]);
    await page.close();
  });
});
