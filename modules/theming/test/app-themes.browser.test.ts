/// <reference lib="dom" />
/**
 * The app on the phone's views (#1559; drawings ios-390 and more-390, the offline mark of
 * 17-states.svg) in each demo theme, as theming publishes them, in Chromium at 390 and 1280 px:
 * the iPhone's steps on Add a shortcut, the offer on Now, Privacy's part for this browser and a page
 * kept for offline use with its mark, as Notify draws them (its tests keep the fixtures equal to
 * the pages) with ui.css and Notify's sheets, shown as app.js, privacy.js and sw.js show them;
 * each in English and in Finnish (the fixtures' `-fi` twins, #1601), and the Language page too.
 * Nothing pushed sideways, every title whole, each step's number, words and icon inside its row,
 * and every word readable on what it sits on (WCAG AA for its size).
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
  ["notify.css", "alerts.css", "now.css", "app.css", "language.css"].map((f) =>
    readFile(new URL(`src/lanstage_notify/static/${f}`, NOTIFY), "utf8"),
  ),
);
const fixture = (name: string) => readFile(new URL(`tests/fixtures/${name}`, NOTIFY), "utf8");
const texts = async (lang: string): Promise<Record<string, string>> =>
  JSON.parse(await readFile(new URL(`src/lanstage_notify/i18n/${lang}.json`, NOTIFY), "utf8")) as Record<string, string>; // prettier-ignore
const SAY = { en: await texts("en"), fi: await texts("fi") };
const NAMES = (await readdir(THEMES, { withFileTypes: true }))
  .filter((d) => d.isDirectory())
  .map((d) => d.name)
  .sort();
// The worker's mark (sw.js, marked), first in a kept page's <main>, in the page's words
// (hub_frame.offline_words) and a phone's clock in that language.
const mark = (lang: "en" | "fi") =>
  `<div class="lanstage-offline" role="status"><b class="lanstage-offline__title">${SAY[lang]["offline.title"]?.replace("{time}", lang === "fi" ? "18.40" : "18:40")}</b><span class="lanstage-offline__line">${SAY[lang]["offline.line"]}</span></div>`; // prettier-ignore
const card = (main: string, inner: string) =>
  `<main class="${main}"><div class="lanstage-front"><div class="lanstage-front__card">${inner}</div></div></main>`; // prettier-ignore
const VIEWS: Record<string, () => Promise<string>> = {};
for (const [lang, end] of [
  ["en", ""],
  ["fi", "-fi"],
] as const) {
  VIEWS[`steps${end}`] = () => fixture(`app-page${end}.html`);
  VIEWS[`offer${end}`] = async () => card("lanstage-now", await fixture(`app-offer${end}.html`));
  VIEWS[`privacy${end}`] = async () => card("lanstage-front", await fixture(`privacy-browser${end}.html`)); // prettier-ignore
  VIEWS[`offline${end}`] = async () => (await fixture(`now-guest${end}.html`)).replace(/<main\b[^>]*>/, (m) => m + mark(lang)); // prettier-ignore
  VIEWS[`language${end}`] = () => fixture(`language${end}.html`);
}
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

async function open(viewport: typeof PHONE, theme: string, view: string): Promise<Page> {
  if (browser === undefined) throw new Error("the suite runs only with a browser");
  const tab = await browser.newPage({ viewport, isMobile: viewport.width < 500 });
  const styles = [UI_CSS, await look(theme), ...SHEETS].map((s) => `<style>${s}</style>`).join("");
  const main = await (VIEWS[view] ?? (() => Promise.resolve("")))();
  const lang = view.endsWith("-fi") ? "fi" : "en";
  await tab.setContent(
    `<!doctype html><html lang="${lang}"><head><meta name="viewport" content="width=device-width, initial-scale=1">${styles}</head><body class="lanstage-page lanstage-surface lanstage-surface--hub">${main}</body></html>`, // prettier-ignore
  );
  // As the scripts show them: the iPhone's way, the offer, this browser's part with alerts on.
  const topics = [SAY[lang]["news.topic.schedule"], SAY[lang]["news.topic.announcements"]].join(", "); // prettier-ignore
  await tab.evaluate((words) => {
    for (const sel of [
      '[data-app="ios"]',
      "[data-app-offer]",
      "[data-browser-privacy]",
      "[data-browser-some]",
    ])
      // prettier-ignore
      document.querySelector(sel)?.removeAttribute("hidden");
    document.querySelector('[data-app="other"]')?.setAttribute("hidden", "");
    document.querySelector("[data-browser-none]")?.setAttribute("hidden", "");
    const topics = document.querySelector("[data-browser-topics]");
    if (topics) topics.textContent = words;
  }, topics);
  return tab;
}

interface Seen {
  scrollWidth: number;
  words: { what: string; contrast: number; large: boolean }[];
  clipped: string[];
  outside: string[];
  shown: number;
  /** How far "Not now" starts from the words above it, in px (#1582). */
  laterOffset: number | null;
  /** The steps' numbers not on the theme's accent colour (ios-390, #1582). */
  offAccent: string[];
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
    const shown = (e: Element) => e.checkVisibility();
    const name = (e: Element) => `${e.className} "${e.textContent.trim().slice(0, 24)}"`;
    const WORDS = [
      ".lanstage-app__title",
      ".lanstage-app__lead",
      ".lanstage-app__num",
      ".lanstage-app__what",
      ".lanstage-alerts__title",
      ".lanstage-alerts__line",
      ".lanstage-alerts__later",
      ".lanstage-appoffer .lanstage-button",
      ".lanstage-browserdata h2",
      ".lanstage-browserdata p:not([hidden])",
      ".lanstage-browserdata .lanstage-button",
      ".lanstage-offline__title",
      ".lanstage-offline__line",
      ".lanstage-language__title",
      ".lanstage-language__name",
      ".lanstage-language__hint",
      ".lanstage-language__note",
      ".lanstage-language .lanstage-button",
      ".lanstage-language .lanstage-notice__title",
    ].join(",");
    const found = [...document.querySelectorAll(WORDS)].filter(shown);
    const words = found.map((e) => {
      const style = getComputedStyle(e);
      const size = Number.parseFloat(style.fontSize);
      const bold = Number.parseInt(style.fontWeight, 10) >= 700;
      return {
        what: name(e),
        contrast: ratio(rgba(style.color), ground(e)),
        large: size >= 24 || (bold && size >= 18.66),
      };
    });
    const TITLES = ".lanstage-app__title, .lanstage-alerts__title, .lanstage-offline__title, .lanstage-browserdata h2, .lanstage-language__title"; // prettier-ignore
    const clipped = [...document.querySelectorAll(TITLES)]
      .filter((e) => shown(e) && e.scrollWidth > e.clientWidth + 1)
      .map(name);
    const outside: string[] = [];
    for (const row of document.querySelectorAll(
      ".lanstage-app__step, .lanstage-appoffer, .lanstage-offline, .lanstage-language__option",
    )) {
      // prettier-ignore
      const box = row.getBoundingClientRect();
      for (const part of row.querySelectorAll(
        ".lanstage-app__num, .lanstage-app__what, .lanstage-i, .lanstage-button, .lanstage-alerts__later, b, span",
      )) {
        // prettier-ignore
        if (!shown(part)) continue;
        const r = part.getBoundingClientRect();
        if (r.left < box.left - 0.5 || r.right > box.right + 0.5) outside.push(name(part));
      }
    }
    const later = document.querySelector(".lanstage-appoffer .lanstage-alerts__later");
    const above = document.querySelector(".lanstage-appoffer .lanstage-alerts__title");
    let laterOffset: number | null = null;
    if (later !== null && above !== null && shown(later)) {
      const text = document.createRange();
      text.selectNodeContents(later);
      laterOffset = text.getBoundingClientRect().left - above.getBoundingClientRect().left;
    }
    const accent = rgba(getComputedStyle(document.body).getPropertyValue("--lanstage-color-accent")).join(); // prettier-ignore
    const offAccent = [...document.querySelectorAll(".lanstage-app__num")]
      .filter((e) => shown(e) && rgba(getComputedStyle(e).backgroundColor).join() !== accent)
      .map(name);
    return { scrollWidth: document.documentElement.scrollWidth, words, clipped, outside, shown: found.length, laterOffset, offAccent }; // prettier-ignore
  });

describe.skipIf(browser === undefined)(
  "The app on the phone's views in every demo theme",
  { timeout: 300_000 },
  () => {
    afterAll(async () => {
      await browser?.close();
    });

    for (const theme of NAMES) {
      it(`${theme}: each view fits and reads at 390 and 1280 px`, async () => {
        for (const viewport of [PHONE, DESK]) {
          for (const view of Object.keys(VIEWS)) {
            const tab = await open(viewport, theme, view);
            try {
              const seen = await measure(tab);
              const where = `${theme} ${view} ${viewport.width}`;
              expect(seen.shown, where).toBeGreaterThan(1);
              expect(seen.scrollWidth, where).toBeLessThanOrEqual(viewport.width);
              expect(seen.clipped, where).toEqual([]);
              expect(seen.outside, where).toEqual([]);
              expect(seen.offAccent, where).toEqual([]);
              if (view.startsWith("offer")) expect(Math.abs(seen.laterOffset ?? 99), where).toBeLessThanOrEqual(1); // prettier-ignore
              for (const w of seen.words) {
                expect(w.contrast, `${where}: ${w.what}`).toBeGreaterThanOrEqual(w.large ? 3 : 4.5); // prettier-ignore
              }
            } finally {
              await tab.close();
            }
          }
        }
      });
    }
  },
);
