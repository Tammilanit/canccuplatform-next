/// <reference lib="dom" />
/**
 * Schedule (#1556) in each of the eight demo themes, as theming publishes them, in Chromium at
 * 390 and 1280 px: the pages as Notify draws them (its tests keep the fixtures equal to the
 * pages), with ui.css and Notify's own sheets. Nothing pushed sideways, every title whole, the
 * badges and stars inside their rows, the list alone on a phone and the item beside it on a PC,
 * and every word readable on what it sits on (WCAG AA for its size; the star 3:1 as a graphic).
 * A row that is over is dimmed on purpose, as drawn, and is not judged. The row of the item a PC
 * shows beside the list is marked there only: a phone shows nothing beside it (#1573).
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
  ["notify.css", "schedule.css"].map((f) =>
    readFile(new URL(`src/lanstage_notify/static/${f}`, NOTIFY), "utf8"),
  ),
);
const NAMES = (await readdir(THEMES, { withFileTypes: true }))
  .filter((d) => d.isDirectory())
  .map((d) => d.name)
  .sort();
const PAGES = ["schedule-list", "schedule-item", "schedule-guest", "schedule-list-fi", "schedule-item-fi", "schedule-guest-fi"] as const; // prettier-ignore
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
  const main = await readFile(new URL(`tests/fixtures/${page}.html`, NOTIFY), "utf8");
  const styles = [UI_CSS, await look(theme), ...SHEETS].map((s) => `<style>${s}</style>`).join("");
  await tab.setContent(
    `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width, initial-scale=1">${styles}</head><body class="lanstage-page lanstage-surface lanstage-surface--hub">${main}</body></html>`, // prettier-ignore
  );
  return tab;
}

interface Seen {
  scrollWidth: number;
  list: boolean;
  aside: boolean;
  words: { what: string; contrast: number; large: boolean }[];
  stars: { what: string; contrast: number }[];
  clipped: string[];
  outside: string[];
  /** Whether the chosen row is drawn apart from its state; null when no chosen row shows. */
  chosen: boolean | null;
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
    // The colour under an element: its own background over its ancestors', down to the page's.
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
    const shown = (e: Element) => e.checkVisibility() && !e.closest(".lanstage-sched__row--done");
    const name = (e: Element) => `${e.className} "${e.textContent.trim().slice(0, 24)}"`;
    const WORDS = [
      ".lanstage-sched__time",
      ".lanstage-sched__title",
      ".lanstage-sched__line",
      ".lanstage-sched .lanstage-badge",
      ".lanstage-sched .lanstage-chip",
      ".lanstage-sched__day",
      ".lanstage-sched__head",
      ".lanstage-sched__big",
      ".lanstage-sched__was",
      ".lanstage-sched__desc",
      ".lanstage-sched__promise",
      ".lanstage-sched__back",
      ".lanstage-sched .lanstage-overline",
      ".lanstage-sched__star--big span",
    ].join(",");
    const words = [...document.querySelectorAll(WORDS)].filter(shown).map((e) => {
      const style = getComputedStyle(e);
      const size = Number.parseFloat(style.fontSize);
      const bold = Number.parseInt(style.fontWeight, 10) >= 700;
      return {
        what: name(e),
        contrast: ratio(rgba(style.color), ground(e)),
        large: size >= 24 || (bold && size >= 18.66),
      };
    });
    const stars = [...document.querySelectorAll(".lanstage-sched__star")]
      .filter(shown)
      .map((e) => ({
        what: name(e),
        contrast: ratio(rgba(getComputedStyle(e).color), ground(e)),
      }));
    const clipped = [...document.querySelectorAll(".lanstage-sched__title, .lanstage-sched__head")]
      .filter((e) => e.checkVisibility() && e.scrollWidth > e.clientWidth + 1)
      .map(name);
    const outside: string[] = [];
    for (const row of document.querySelectorAll(".lanstage-sched__row")) {
      if (!row.checkVisibility()) continue;
      const box = row.getBoundingClientRect();
      for (const part of row.querySelectorAll(".lanstage-badge, .lanstage-sched__star")) {
        const r = part.getBoundingClientRect();
        if (r.left < box.left - 0.5 || r.right > box.right + 0.5) outside.push(name(part));
      }
    }
    const visible = (sel: string) => document.querySelector(sel)?.checkVisibility() ?? false;
    let chosen: boolean | null = null;
    const row = document.querySelector('.lanstage-sched__row[aria-current="true"]');
    if (row?.checkVisibility()) {
      const marked = getComputedStyle(row).backgroundColor;
      row.removeAttribute("aria-current");
      chosen = marked !== getComputedStyle(row).backgroundColor;
      row.setAttribute("aria-current", "true");
    }
    return {
      scrollWidth: document.documentElement.scrollWidth,
      list: visible(".lanstage-sched__list"),
      aside: visible(".lanstage-sched__card"),
      words,
      stars,
      clipped,
      outside,
      chosen,
    };
  });

describe.skipIf(browser === undefined)("Schedule in every demo theme", { timeout: 300_000 }, () => {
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
    it(`lays out the list and the item at ${width} px, whole and readable`, async () => {
      for (const theme of NAMES) {
        for (const page of PAGES) {
          const tab = await open(viewport, theme, page);
          const at = `${theme} · ${page} · ${width}`;
          try {
            const m = await measure(tab);
            expect(m.scrollWidth, at).toBe(viewport.width);
            // A phone shows the list's page as the list and an item's page as the item; a PC both.
            const item = page.startsWith("schedule-item");
            expect(m.list, at).toBe(width === "1280" || !item);
            expect(m.aside, at).toBe(width === "1280" || item);
            expect(m.clipped, at).toEqual([]);
            expect(m.outside, at).toEqual([]);
            expect(m.stars.length, at).toBeGreaterThan(0);
            if (m.chosen !== null) expect(m.chosen, at).toBe(width === "1280");
            for (const s of m.stars)
              expect(s.contrast, `${at} · ${s.what}`).toBeGreaterThanOrEqual(3);
            for (const w of m.words)
              expect(w.contrast, `${at} · ${w.what}`).toBeGreaterThanOrEqual(w.large ? 3 : 4.5);
          } finally {
            await tab.close();
          }
        }
      }
    });
  }
});
