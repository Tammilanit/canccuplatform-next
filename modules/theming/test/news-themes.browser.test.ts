/// <reference lib="dom" />
/**
 * The bell page and the question that asks for alerts (#1558) in each of the eight demo themes, as
 * theming publishes them, in Chromium at 390 and 1280 px: the pages as Notify draws them (its
 * tests keep the fixtures equal to the pages), with ui.css and Notify's own sheets, the card and
 * the unread dots shown as alerts.js shows them. Nothing pushed sideways, every title whole, the
 * time, dot and switch inside their rows, the news first on a phone and the switches beside it on
 * a PC, the question open over the page, and every word readable on what it sits on (WCAG AA for
 * its size). A switch that waits for alerts to be on is dimmed on purpose and is not judged.
 */
import { readFile, readdir } from "node:fs/promises";
import type { Page } from "playwright-core";
import { afterAll, describe, expect, it } from "vitest";
import { compileCss } from "../src/css.js";
import { parseManifest } from "../src/manifest.js";
import { manifestCss, manifestTokens } from "../src/tokens.js";
import { launch } from "./chromium.js";

const browser = await launch();
const THEMES = new URL("../../../events/demo/themes/", import.meta.url);
const NOTIFY = new URL("../../notify/", import.meta.url);
const UI_CSS = await readFile(new URL("../node_modules/@lanstage/ui/ui.css", import.meta.url), "utf8"); // prettier-ignore
const SHEETS = await Promise.all(
  ["notify.css", "alerts.css", "news.css"].map((f) =>
    readFile(new URL(`src/lanstage_notify/static/${f}`, NOTIFY), "utf8"),
  ),
);
const NAMES = (await readdir(THEMES, { withFileTypes: true }))
  .filter((d) => d.isDirectory())
  .map((d) => d.name)
  .sort();
const PAGES = ["news-member", "news-guest", "alerts-ask", "news-member-fi", "news-guest-fi", "alerts-ask-fi"] as const; // prettier-ignore
const PHONE = { width: 390, height: 844 };
const DESK = { width: 1280, height: 800 };

async function look(name: string): Promise<string> {
  const root = new URL(`${name}/`, THEMES);
  const parsed = parseManifest(await readFile(new URL("theme.yaml", root)));
  if (!parsed.ok) throw new Error(parsed.why);
  const m = parsed.manifest;
  const files = await Promise.all(
    ((m as { css?: string[] }).css ?? []).map(async (path) => ({
      path,
      bytes: await readFile(new URL(path, root)),
    })),
  );
  return `${manifestCss(m, manifestTokens(m))}\n${compileCss(files, () => "data:,")}`;
}

async function open(viewport: typeof PHONE, theme: string, page: string): Promise<Page> {
  if (browser === undefined) throw new Error("the suite runs only with a browser");
  const tab = await browser.newPage({ viewport, isMobile: viewport.width < 500 });
  const drawn = await readFile(new URL(`tests/fixtures/${page}.html`, NOTIFY), "utf8");
  // Now draws the card inside the front door's card, narrower than the page (#1578).
  const main = page.startsWith("alerts-ask") ? `<div class="lanstage-front"><div class="lanstage-front__card">${drawn}</div></div>` : drawn; // prettier-ignore
  // The question sits on Now, under the card list; the bell page is its <main>.
  const styles = [UI_CSS, await look(theme), ...SHEETS].map((s) => `<style>${s}</style>`).join("");
  await tab.setContent(
    `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width, initial-scale=1">${styles}</head><body class="lanstage-page lanstage-surface lanstage-surface--hub">${main}</body></html>`, // prettier-ignore
  );
  // As alerts.js shows them: the card, the dots of news after the last visit, the question.
  // A member's browser has alerts on: no card, and the way to turn them off.
  const shown = page.startsWith("news-member")
    ? "[data-alerts-stop], .lanstage-news__dot"
    : "[data-alerts]";
  await tab.evaluate((sel) => {
    for (const e of document.querySelectorAll(sel)) e.removeAttribute("hidden");
    document.querySelector<HTMLDialogElement>("[data-alerts-sheet]")?.showModal();
  }, shown);
  if (!page.startsWith("alerts")) await tab.evaluate(() => document.querySelector<HTMLDialogElement>("[data-alerts-sheet]")?.close()); // prettier-ignore
  return tab;
}

interface Seen {
  scrollWidth: number;
  side: boolean | null;
  sheet: { open: boolean; inside: boolean };
  words: { what: string; contrast: number; large: boolean }[];
  clipped: string[];
  outside: string[];
  beside: boolean | null;
}

const measure = (tab: Page): Promise<Seen> =>
  tab.evaluate(() => {
    const ctx = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
    if (ctx === null) throw new Error("no canvas");
    const rgba = (colour: string): number[] => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = colour;
      ctx.fillRect(0, 0, 1, 1);
      return [...ctx.getImageData(0, 0, 1, 1).data].map((v, i) => (i === 3 ? v / 255 : v));
    };
    const page = rgba(getComputedStyle(document.body).getPropertyValue("--lanstage-color-background")); // prettier-ignore
    const ground = (el: Element | null): number[] => {
      const layers: number[][] = [];
      for (let e = el; e !== null; e = e.parentElement) {
        const c = rgba(getComputedStyle(e).backgroundColor);
        layers.push(c);
        if ((c[3] ?? 0) >= 1) break;
      }
      let out = page.slice(0, 3);
      for (const c of layers.reverse()) {
        const a = c[3] ?? 0;
        out = out.map((v, i) => (c[i] ?? 0) * a + v * (1 - a));
      }
      return out;
    };
    const lum = (c: number[]) => {
      const [r = 0, g = 0, b = 0] = c.map((v) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const ratio = (a: number[], b: number[]) => {
      const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
      return ((hi ?? 0) + 0.05) / ((lo ?? 0) + 0.05);
    };
    const sheet = document.querySelector<HTMLDialogElement>("[data-alerts-sheet]");
    // Under an open question only the question is judged: the page behind it is dimmed.
    const scope: ParentNode = sheet?.open ? sheet : document;
    const shown = (e: Element) => e.checkVisibility();
    const name = (e: Element) => `${e.className} "${e.textContent.trim().slice(0, 24)}"`;
    const WORDS = [
      ".lanstage-news__head",
      ".lanstage-news__title",
      ".lanstage-news__body",
      ".lanstage-news__mark",
      ".lanstage-news__when time",
      ".lanstage-news__name",
      ".lanstage-news__desc",
      ".lanstage-news__line",
      ".lanstage-news__signin",
      ".lanstage-news__stop",
      ".lanstage-alerts__title",
      ".lanstage-alerts__line",
      ".lanstage-alerts-sheet__title",
      ".lanstage-alerts-sheet__text",
      ".lanstage-alerts .lanstage-button:not([hidden])",
      ".lanstage-alerts-sheet .lanstage-button",
    ].join(",");
    const words = [...scope.querySelectorAll(WORDS)]
      .filter(shown)
      .filter((e) => !e.closest(".lanstage-news__switch:has(:disabled)"))
      .map((e) => {
        const style = getComputedStyle(e);
        const size = Number.parseFloat(style.fontSize);
        const bold = Number.parseInt(style.fontWeight, 10) >= 700;
        return {
          what: name(e),
          contrast: ratio(rgba(style.color), ground(e)),
          large: size >= 24 || (bold && size >= 18.66),
        };
      });
    const TITLES = ".lanstage-news__title, .lanstage-news__name, .lanstage-alerts__title, .lanstage-alerts-sheet__title"; // prettier-ignore
    const clipped = [...scope.querySelectorAll(TITLES)]
      .filter((e) => e.checkVisibility() && e.scrollWidth > e.clientWidth + 1)
      .map(name);
    const outside: string[] = [];
    const ROWS = ".lanstage-news__item, .lanstage-news__switch, .lanstage-news__device, .lanstage-alerts:not([hidden])"; // prettier-ignore
    for (const row of scope.querySelectorAll(ROWS)) {
      if (!row.checkVisibility()) continue;
      const box = row.getBoundingClientRect();
      const PARTS = ".lanstage-news__when, .lanstage-news__dot, .lanstage-switch, .lanstage-badge, .lanstage-button, .lanstage-news__signin"; // prettier-ignore
      for (const part of row.querySelectorAll(PARTS)) {
        if (!part.checkVisibility()) continue;
        const r = part.getBoundingClientRect();
        if (r.left < box.left - 0.5 || r.right > box.right + 0.5) outside.push(name(part));
      }
    }
    const feed = document.querySelector(".lanstage-news__feed")?.getBoundingClientRect();
    const prefs = document.querySelector(".lanstage-news__prefs")?.getBoundingClientRect();
    const box = sheet?.getBoundingClientRect();
    // The card's Turn on sits beside its words, as ask-390 draws it, not under them (#1578).
    const text = document.querySelector(".lanstage-alerts__text")?.getBoundingClientRect();
    const on = document.querySelector("[data-alerts-on]")?.getBoundingClientRect();
    const middle = on ? (on.top + on.bottom) / 2 : 0;
    return {
      beside: text && on ? on.left >= text.right && middle > text.top && middle < text.bottom : null, // prettier-ignore
      scrollWidth: document.documentElement.scrollWidth,
      side: feed && prefs ? prefs.left >= feed.right : null,
      sheet: {
        open: sheet?.open ?? false,
        inside: box ? box.left >= 0 && box.right <= innerWidth + 0.5 && box.bottom <= innerHeight + 0.5 : false, // prettier-ignore
      },
      words,
      clipped,
      outside,
    };
  });

describe.skipIf(browser === undefined)(
  "The bell page and the question in every demo theme",
  { timeout: 300_000 },
  () => {
    // prettier-ignore
    afterAll(async () => {
    await browser?.close();
  });

    it("finds the eight demo themes", () => {
      expect(NAMES).toHaveLength(8);
    });

    for (const [width, viewport] of [
      ["390", PHONE],
      ["1280", DESK],
    ] as const) {
      it(`lays out the news, the switches and the question at ${width} px, whole and readable`, async () => {
        // prettier-ignore
        for (const theme of NAMES) {
        for (const page of PAGES) {
          const tab = await open(viewport, theme, page);
          const at = `${theme} · ${page} · ${width}`;
          try {
            const m = await measure(tab);
            expect(m.scrollWidth, at).toBe(viewport.width);
            if (page.startsWith("alerts-ask")) {
              expect(m.sheet, at).toEqual({ open: true, inside: true });
              expect(m.beside, at).toBe(true);
            } else {
              // A phone stacks the news over the switches; a PC sets them side by side.
              expect(m.side, at).toBe(width === "1280");
            }
            expect(m.clipped, at).toEqual([]);
            expect(m.outside, at).toEqual([]);
            expect(m.words.length, at).toBeGreaterThan(0);
            for (const w of m.words)
              expect(w.contrast, `${at} · ${w.what}`).toBeGreaterThanOrEqual(w.large ? 3 : 4.5);
          } finally {
            await tab.close();
          }
        }
      }
      });
    }
  },
);
