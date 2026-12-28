/// <reference lib="dom" />
/**
 * The side menu's find field on a PC in Chromium (#1671): it stays at the menu's top while the
 * pages scroll under it, as the foot stays at its bottom, so a page low in the menu still shows
 * it; the open page's row is still scrolled into view between the two (admin's shell.js).
 */
import { readFileSync } from "node:fs";
import type { Page } from "playwright-core";
import { afterAll, describe, expect, it } from "vitest";
import { html } from "../src/html.js";
import { shellPage, type EventInfo } from "../src/shell.js";
import menu from "../src/menu.json" with { type: "json" };
import { launch } from "./chromium.js";

const browser = await launch();
const css = readFileSync(new URL("../ui.css", import.meta.url), "utf8");
const shellJs = readFileSync(
  new URL("../../../modules/admin/src/lanstage_admin/static/shell.js", import.meta.url),
  "utf8",
);
const EVENT: EventInfo = {
  name: "Demo Event",
  status: "live",
  timeZone: "UTC",
  startsAt: "2026-03-14T08:00:00Z",
  endsAt: "2026-03-15T16:00:00Z",
};
// Every right of the menu, so every page is in it.
const RIGHTS = new Set(menu.groups.flatMap((g) => g.items.flatMap((i) => i.rights)));

async function open(current: string, event: EventInfo = EVENT): Promise<Page> {
  if (browser === undefined) throw new Error("the suite runs only with a browser");
  const doc = String(
    shellPage({
      title: "A page",
      description: "Low in the menu.",
      body: html`<p>Body</p>`,
      current,
      event,
      now: new Date("2026-03-14T18:02:00Z"),
      logoUrl: "data:image/gif;base64,R0lGODlhAQABAAAAACw=",
      session: { userName: "Demo Organiser", rights: RIGHTS, look: null },
    }),
  )
    .replace(/<link rel="stylesheet"[^>]*>/, `<style>${css}</style>`)
    .replace(/<script[^>]*><\/script>/g, "")
    .replace(
      "</body>",
      `<script>${shellJs.replace(/^if \("serviceWorker"[\s\S]*?\n}\n/m, "")}</script></body>`,
    );
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.setContent(doc);
  return page;
}

/** Where the field, the open row and the foot sit, and whether the field is on top at its centre. */
const layout = (page: Page) =>
  page.evaluate(() => {
    const box = (sel: string) => {
      const r = document.querySelector(sel)?.getBoundingClientRect();
      return {
        top: r?.top ?? NaN,
        bottom: r?.bottom ?? NaN,
        mid: r ? (r.left + r.right) / 2 : NaN,
      };
    };
    const menuBox = box(".lanstage-menu");
    const field = box(".lanstage-find__input");
    const hit = document.elementFromPoint(field.mid, (field.top + field.bottom) / 2);
    return {
      menu: menuBox,
      field,
      fieldOnTop: hit?.classList.contains("lanstage-find__input") ?? false,
      item: box('.lanstage-menu__item[aria-current="page"]'),
      foot: box(".lanstage-menu__foot"),
      findBox: box(".lanstage-find"),
      scrolled: document.querySelector(".lanstage-menu")?.scrollTop ?? 0,
    };
  });

describe.skipIf(browser === undefined)("the menu's find field on a PC (#1671)", () => {
  afterAll(async () => {
    await browser?.close();
  });

  it.each([
    ["the menu's last page", "integrations", EVENT],
    [
      "Discord, with an archived event's banner",
      "discord",
      { ...EVENT, status: "archived" as const },
    ],
  ])("is in view on %s at 1280 × 720, with the open row in view below it", async (_, id, event) => {
    const page = await open(id, event);
    const l = await layout(page);
    expect(l.scrolled).toBeGreaterThan(0);
    expect(l.field.top).toBeGreaterThanOrEqual(l.menu.top);
    expect(l.fieldOnTop).toBe(true);
    expect(l.item.top).toBeGreaterThanOrEqual(l.findBox.bottom);
    expect(l.item.bottom).toBeLessThanOrEqual(l.foot.top);
    await page.close();
  });

  // Admin answers at most 8 results; the list takes the pages' place but must leave the foot's
  // Profile and Sign out clear, and its last row within reach, at either end of the menu.
  it.each([
    ["the menu's first page", "home", EVENT],
    [
      "Discord, with an archived event's banner",
      "discord",
      { ...EVENT, status: "archived" as const },
    ],
  ])("leaves the foot clear with 8 results open on %s", async (_, id, event) => {
    const page = await open(id, event);
    await page.evaluate(() => {
      const list = document.querySelector<HTMLElement>("#lanstage-find-list");
      if (!list) return;
      list.innerHTML = Array.from(
        { length: 8 },
        (_, i) =>
          `<li class="lanstage-find__item" role="option"><a href="#"><span class="lanstage-find__label">A long setting label number ${i + 1}</span><span class="lanstage-find__where">Moments · Scenes</span></a></li>`,
      ).join("");
      list.hidden = false;
    });
    const hits = () =>
      page.evaluate(() => {
        const onTop = (el: Element | null) => {
          const r = el?.getBoundingClientRect();
          if (!el || !r) return false;
          return el.contains(
            document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2),
          );
        };
        const list = document.querySelector("#lanstage-find-list");
        if (list) list.scrollTop = list.scrollHeight;
        const rows = document.querySelectorAll(".lanstage-find__item");
        return {
          profile: onTop(document.querySelector(".lanstage-menu__foot .lanstage-user")),
          signOut: onTop(document.querySelector(".lanstage-menu__foot button")),
          lastRow: onTop(rows[rows.length - 1] ?? null),
        };
      });
    const menu = page.locator(".lanstage-menu");
    await menu.evaluate((m) => (m.scrollTop = 0));
    expect(await hits()).toEqual({ profile: true, signOut: true, lastRow: true });
    await menu.evaluate((m) => (m.scrollTop = m.scrollHeight));
    expect(await hits()).toEqual({ profile: true, signOut: true, lastRow: true });
    await page.close();
  });

  it("stays at the top as the menu scrolls to its end", async () => {
    const page = await open("home");
    await page.locator(".lanstage-menu").evaluate((m) => (m.scrollTop = m.scrollHeight));
    const l = await layout(page);
    expect(l.field.top).toBeGreaterThanOrEqual(l.menu.top);
    expect(l.fieldOnTop).toBe(true);
    await page.close();
  });
});
