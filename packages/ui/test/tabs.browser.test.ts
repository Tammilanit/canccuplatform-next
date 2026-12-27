/// <reference lib="dom" />
/**
 * A page's tabs on a phone in Chromium (#1671): as many as fit the row at 360 and 390 px, the
 * current one always, the rest behind "N more"; no tab is cut and nothing scrolls sideways. The
 * fitting is admin's shell.js, which every shell loads; without it the server's three stand.
 */
import { readFileSync } from "node:fs";
import type { Page } from "playwright-core";
import { afterAll, describe, expect, it } from "vitest";
import { html } from "../src/html.js";
import { shellPage, type Tab } from "../src/shell.js";
import { launch } from "./chromium.js";

const browser = await launch();
const css = readFileSync(new URL("../ui.css", import.meta.url), "utf8");
const shellJs = readFileSync(
  new URL("../../../modules/admin/src/lanstage_admin/static/shell.js", import.meta.url),
  "utf8",
);

const tabs = (labels: string[], current: number): Tab[] =>
  labels.map((label, i) => ({ href: `/t/${String(i)}`, label, current: i === current }));
// The longest tab sets of the organiser pages (Food, Tournament for a lead, the Theme studio).
const FOOD = ["Orders", "Pizzerias and menus", "Record", "Settings"];
const TOURNAMENT = ["Sessions", "Standings and final", "Clips", "Settings"];
const STUDIO = ["Pick a look", "Make it yours", "Advanced", "History"];
const SHORT = ["Run of show", "Templates"];

async function render(width: number, list: Tab[], script = true): Promise<Page> {
  if (browser === undefined) throw new Error("the suite runs only with a browser");
  const doc = String(
    shellPage({
      title: "Tabs",
      description: "Where the tabs are tried.",
      body: html`<p>Body</p>`,
      tabs: list,
      session: { userName: "Demo Organiser", rights: new Set(["admin.settings.read"]) },
    }),
  )
    .replace(/<link rel="stylesheet"[^>]*>/, `<style>${css}</style>`)
    .replace(/<script[^>]*><\/script>/g, "")
    .replace(
      "</body>",
      script
        ? `<script>${shellJs.replace(/^if \("serviceWorker"[\s\S]*?\n}\n/m, "")}</script></body>`
        : "</body>",
    );
  const page = await browser.newPage({ viewport: { width, height: 800 } });
  await page.setContent(doc);
  return page;
}

interface Row {
  shown: string[];
  more: string | null;
  menu: string[];
  /** Tabs whose box ends past the row's content edge, or whose label is clipped. */
  cut: string[];
  sideways: boolean;
}

const row = (page: Page): Promise<Row> =>
  page.evaluate(() => {
    const nav = document.querySelector(".lanstage-tabs") as HTMLElement;
    const pad = parseFloat(getComputedStyle(nav).paddingRight);
    const edge = nav.getBoundingClientRect().right - pad;
    const seen = (el: Element) => getComputedStyle(el).display !== "none";
    const links = [...nav.querySelectorAll(":scope > a")].filter(seen);
    const more = nav.querySelector(":scope > .lanstage-tabs__more");
    return {
      shown: links.map((a) => a.textContent ?? ""),
      more: more && seen(more) ? (more.textContent ?? "") : null,
      menu: [...nav.querySelectorAll(".lanstage-tabs__menu a")].map((a) => a.textContent ?? ""),
      cut: [...links, ...(more && seen(more) ? [more] : [])]
        .filter((el) => el.getBoundingClientRect().right > edge + 0.5 || el.scrollWidth > el.clientWidth)
        .map((el) => el.textContent ?? ""),
      sideways:
        nav.scrollWidth > nav.clientWidth ||
        document.documentElement.scrollWidth > window.innerWidth,
    };
  });

describe.skipIf(browser === undefined)("a page's tabs on a phone (#1671)", () => {
  afterAll(async () => {
    await browser?.close();
  });

  it.each([360, 390])("cuts no tab of the longest sets at %i px", async (width) => {
    for (const labels of [FOOD, TOURNAMENT, STUDIO])
      for (let here = 0; here < labels.length; here++) {
        const page = await render(width, tabs(labels, here));
        const r = await row(page);
        await page.close();
        const at = `${labels.join("/")}, ${labels[here] ?? ""} open`;
        expect(r.cut, at).toEqual([]);
        expect(r.sideways, at).toBe(false);
        expect(r.shown, at).toContain(labels[here]);
        // Every tab is either in the row or behind "N more", in its order.
        expect([...r.shown, ...r.menu].sort(), at).toEqual([...labels].sort());
        expect(r.menu, at).toEqual(labels.filter((l) => !r.shown.includes(l)));
        expect(r.more, at).toBe(r.menu.length ? `${String(r.menu.length)} more` : null);
      }
  });

  it("shows as many as fit, in their order, with the open one among them", async () => {
    const page = await render(390, tabs(FOOD, 3));
    // "Pizzerias and menus" leaves no room for Settings beside it: Orders and Settings show.
    expect(await row(page)).toMatchObject({
      shown: ["Orders", "Settings"],
      more: "2 more",
      menu: ["Pizzerias and menus", "Record"],
    });
    await page.close();
  });

  it("keeps tabs that fit as they are, with no count", async () => {
    const page = await render(360, tabs(SHORT, 1));
    expect(await row(page)).toMatchObject({ shown: SHORT, more: null, menu: [] });
    await page.close();
  });

  it("fits again when the window narrows, and shows every tab on a PC", async () => {
    const page = await render(1280, tabs(TOURNAMENT, 0));
    expect((await row(page)).shown).toEqual(TOURNAMENT);
    await page.setViewportSize({ width: 360, height: 800 });
    await expect.poll(async () => (await row(page)).cut).toEqual([]);
    expect((await row(page)).shown).toContain("Sessions");
    await page.close();
  });
});
