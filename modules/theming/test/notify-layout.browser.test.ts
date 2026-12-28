/// <reference lib="dom" />
/**
 * Notifications, Advanced and Privacy at a PC's width and a phone's (#1708; drawings priv-1280
 * and priv-390, and sheet 01 of #782 for Notifications), in Chromium at 1280 and 390 px, on the
 * parts as Notify draws them (its tests keep tests/fixtures/topics-*.html and privacy-page*.html
 * equal to the pages) with ui.css and Notify's sheets. Privacy on a PC: each card's halves side by
 * side, From Discord's four parts in two columns, at a readable width; on a phone the same order
 * in one column. Notifications: a kind's switch in its title's line at the card's right, the
 * example in one row, a kind about half the old 330 px; each health check one line. Advanced: a
 * kind's two channel switches share a line on a PC.
 */
import { readFile } from "node:fs/promises";
import type { Page } from "playwright-core";
import { afterAll, describe, expect, it } from "vitest";
import { launch } from "./chromium.js";

const browser = await launch();
const NOTIFY = new URL("../../notify/", import.meta.url);
const UI_CSS = await readFile(new URL("../node_modules/@lanstage/ui/ui.css", import.meta.url), "utf8"); // prettier-ignore
const sheet = (f: string) => readFile(new URL(`src/lanstage_notify/static/${f}`, NOTIFY), "utf8");
const SHEETS = await Promise.all(["notify.css", "privacy.css"].map(sheet));
const fixture = (name: string) => readFile(new URL(`tests/fixtures/${name}`, NOTIFY), "utf8");
const PHONE = { width: 390, height: 844 };
const DESK = { width: 1280, height: 800 };
/** The organiser shell's content column at 1280 px: the page less its menu and padding. */
const CONTENT = 1280 - 256 - 80;

interface Box {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

async function open(viewport: typeof PHONE, body: string, surface: "hub" | "admin"): Promise<Page> {
  if (browser === undefined) throw new Error("the suite runs only with a browser");
  const tab = await browser.newPage({ viewport, isMobile: viewport.width < 500 });
  const styles = [UI_CSS, ...SHEETS].map((s) => `<style>${s}</style>`).join("");
  await tab.setContent(
    `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1">${styles}</head><body class="lanstage-page lanstage-surface lanstage-surface--${surface}">${body}</body></html>`, // prettier-ignore
  );
  // As privacy.js shows this browser's part, and as topics.js hides Save, which a switch does.
  await tab.evaluate(() => {
    document.querySelector("[data-browser-privacy]")?.removeAttribute("hidden");
    for (const save of document.querySelectorAll<HTMLElement>(".lanstage-notify-save")) save.hidden = true; // prettier-ignore
  });
  return tab;
}

const boxes = (tab: Page, sel: string): Promise<Box[]> =>
  tab.$$eval(sel, (els) =>
    els.map((e) => {
      const r = e.getBoundingClientRect();
      return { top: r.top, bottom: r.bottom, left: r.left, right: r.right };
    }),
  );
/** How much narrower each match is than the content box of what holds it: 0 when it fills it. */
const short = (tab: Page, sel: string): Promise<number[]> =>
  tab.$$eval(sel, (els) =>
    els.map((e) => {
      const p = e.parentElement as HTMLElement;
      const pad = parseFloat(getComputedStyle(p).paddingLeft) + parseFloat(getComputedStyle(p).paddingRight); // prettier-ignore
      return Math.round(p.clientWidth - pad - e.getBoundingClientRect().width);
    }),
  );
const overflow = (tab: Page) =>
  tab.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
/** Side by side: the same top, the second to the right of the first. */
const beside = (a: Box | undefined, b: Box | undefined, slack = 2) =>
  a !== undefined && b !== undefined && Math.abs(a.top - b.top) < slack && b.left >= a.right;
/** One row: each to the right of the one before, all across the first one's height. */
const inRow = (list: Box[]) =>
  list.every((b, i) => i === 0 || (b.left >= (list[i - 1]?.right ?? 0) && b.top < (list[0]?.bottom ?? 0) && b.bottom > (list[0]?.top ?? 0))); // prettier-ignore
/** One column: the same left, each under the one before. */
const column = (list: Box[]) =>
  list.every((b, i) => i === 0 || (Math.abs(b.left - (list[0]?.left ?? 0)) < 2 && b.top >= (list[i - 1]?.bottom ?? 0))); // prettier-ignore

afterAll(async () => {
  await browser?.close();
});

describe.skipIf(browser === undefined)("Privacy at a PC's width and a phone's", () => {
  for (const name of ["privacy-page.html", "privacy-page-fi.html"]) {
    it(`${name}: on a PC each card's halves side by side, at a readable width`, async () => {
      const tab = await open(DESK, await fixture(name), "hub");
      const pair = await boxes(tab, ".lanstage-privacy__card--pair > .lanstage-privacy__part");
      expect(beside(pair[0], pair[1])).toBe(true);
      const discord = await boxes(tab, ".lanstage-privacy__cols > .lanstage-privacy__part");
      expect(discord).toHaveLength(4);
      expect(beside(discord[0], discord[1]) && beside(discord[2], discord[3])).toBe(true);
      expect((discord[2]?.top ?? 0) > Math.max(discord[0]?.bottom ?? 0, discord[1]?.bottom ?? 0)).toBe(true); // prettier-ignore
      const given = await boxes(tab, ".lanstage-browserdata__given, .lanstage-browserdata__kept");
      expect(beside(given[0], given[1])).toBe(true);
      const [main] = await boxes(tab, ".lanstage-privacy");
      const width = (main?.right ?? 0) - (main?.left ?? 0);
      expect(width).toBeGreaterThan(1000);
      expect(width).toBeLessThanOrEqual(76 * 16);
      expect(await overflow(tab)).toBe(0);
      await tab.close();
    });

    it(`${name}: on a phone the same order in one column`, async () => {
      const tab = await open(PHONE, await fixture(name), "hub");
      const order = await boxes(tab, ".lanstage-privacy__title, .lanstage-privacy__lead, .lanstage-privacy__part, .lanstage-browserdata__given, .lanstage-browserdata__kept"); // prettier-ignore
      expect(order.length).toBe(2 + 6 + 2);
      expect(column(order.slice(2))).toBe(true);
      expect(order.every((b, i) => i === 0 || b.top > (order[i - 1]?.top ?? 0))).toBe(true);
      expect(await overflow(tab)).toBe(0);
      await tab.close();
    });
  }
});

/** A fixture of the organiser shell's page in a column as wide as the shell's at 1280 px. */
const inShell = async (name: string, width: number) =>
  `<main class="lanstage-main" style="width:${width}px;margin:0 1rem">${await fixture(name)}</main>`;

describe.skipIf(browser === undefined)("Notifications and Advanced at a PC's width", () => {
  it("a kind: its switch in its title's line at the card's right, the example one row, about half the old height", async () => {
    const tab = await open(DESK, await inShell("topics-kinds.html", CONTENT), "admin");
    const cards = await boxes(tab, ".lanstage-notify-kind");
    expect(cards.length).toBeGreaterThan(0);
    expect(new Set(await short(tab, ".lanstage-notify-kind"))).toEqual(new Set([0]));
    for (const [i, card] of cards.entries()) {
      expect(card.bottom - card.top).toBeLessThanOrEqual(180);
      const [title] = await boxes(tab, `.lanstage-notify-kind:nth-of-type(${i + 1}) .lanstage-card__title`); // prettier-ignore
      const [state] = await boxes(tab, `.lanstage-notify-kind:nth-of-type(${i + 1}) .lanstage-notify-state`); // prettier-ignore
      const middle = (b: Box | undefined) => ((b?.top ?? 0) + (b?.bottom ?? 0)) / 2;
      expect(Math.abs(middle(title) - middle(state))).toBeLessThan(8);
      expect(card.right - (state?.right ?? 0)).toBeLessThan(80);
    }
    const row = await boxes(tab, ".lanstage-notify-kind:first-of-type .lanstage-notify-example__phone > *"); // prettier-ignore
    expect(row).toHaveLength(3);
    expect(inRow(row)).toBe(true);
    // Only the state the switch is in is shown, beside it, and it follows the switch.
    const shown = () =>
      tab.$$eval(".lanstage-notify-state", (states) =>
        states.map((st) => {
          const on = (st.querySelector("input") as HTMLInputElement).checked;
          const seen = [...st.querySelectorAll("label > [aria-hidden]")].filter((e) => getComputedStyle(e).display !== "none"); // prettier-ignore
          return `${on}:${seen.map((e) => e.textContent).join("")}`;
        }),
      );
    expect((await shown()).every((s) => s === "true:On" || s === "false:Off")).toBe(true);
    await tab.click(".lanstage-notify-kind:first-of-type .lanstage-notify-state input");
    expect((await shown()).every((s) => s === "true:On" || s === "false:Off")).toBe(true);
    expect((await shown())[0]).toBe("false:Off");
    await tab.close();
  });

  it("each health check is one line: its name and chip, then what it says", async () => {
    const tab = await open(DESK, await inShell("topics-health.html", CONTENT), "admin");
    const heads = await boxes(tab, ".lanstage-notify-health__head");
    const said = await boxes(tab, ".lanstage-notify-health__said");
    expect(heads).toHaveLength(4);
    for (const [i, head] of heads.entries()) expect(beside(head, said[i], 12)).toBe(true);
    await tab.close();
  });

  it("Advanced: a kind's two channel switches share a line on a PC, not on a phone", async () => {
    const desk = await open(DESK, await inShell("topics-advanced.html", CONTENT), "admin");
    expect(new Set(await short(desk, ".lanstage-notify-topic"))).toEqual(new Set([0]));
    const two = await boxes(desk, ".lanstage-notify-pair > .lanstage-notify-switch");
    expect(two).toHaveLength(2);
    expect(beside(two[0], two[1])).toBe(true);
    await desk.close();
    const phone = await open(PHONE, await inShell("topics-advanced.html", 358), "admin");
    expect(column(await boxes(phone, ".lanstage-notify-pair > .lanstage-notify-switch"))).toBe(true); // prettier-ignore
    await phone.close();
  });
});
