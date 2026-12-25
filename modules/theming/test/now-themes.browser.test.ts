/// <reference lib="dom" />
/**
 * Now (#1557) in each of the eight demo themes, as theming publishes them, in Chromium at 390 and
 * 1280 px: the page as Notify draws it for a member and for a guest (its tests keep the fixtures
 * equal to the page), with ui.css and Notify's own sheets. Nothing pushed sideways, every name
 * whole, the badges, Join and the star inside their boxes, the boxes in the plan's order on a
 * phone and in two columns on a PC (For you beside what is on, now-1280), and every word readable
 * on what it sits on (WCAG AA for its size; the star 3:1 as a graphic).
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
  ["notify.css", "now.css"].map((f) =>
    readFile(new URL(`src/lanstage_notify/static/${f}`, NOTIFY), "utf8"),
  ),
);
const NAMES = (await readdir(THEMES, { withFileTypes: true }))
  .filter((d) => d.isDirectory())
  .map((d) => d.name)
  .sort();
const PAGES = ["now-member", "now-guest", "now-member-fi", "now-guest-fi"] as const;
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
  words: { what: string; contrast: number; large: boolean }[];
  stars: { what: string; contrast: number }[];
  clipped: string[];
  outside: string[];
  boxes: { box: string; top: number; left: number; right: number }[];
}

/** The plan's order of Now's boxes on a phone (now-390, guest-390). */
const PHONE_ORDER = ["for-you", "now", "next", "message", "pizza", "hot", "venue"];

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
    const shown = (e: Element) => e.checkVisibility();
    const name = (e: Element) => `${e.className} "${e.textContent.trim().slice(0, 24)}"`;
    const WORDS = [
      ".lanstage-now__time",
      ".lanstage-now__title",
      ".lanstage-now__name",
      ".lanstage-now__line",
      ".lanstage-now__game",
      ".lanstage-now__big",
      ".lanstage-now .lanstage-overline",
      ".lanstage-now .lanstage-badge",
      ".lanstage-now__reveal summary",
      ".lanstage-now__join",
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
    const stars = [...document.querySelectorAll(".lanstage-now__star")].filter(shown).map((e) => ({
      what: name(e),
      contrast: ratio(rgba(getComputedStyle(e).color), ground(e)),
    }));
    const clipped = [
      ...document.querySelectorAll(
        ".lanstage-now__title, .lanstage-now__name, .lanstage-now__game",
      ),
    ]
      .filter((e) => e.checkVisibility() && e.scrollWidth > e.clientWidth + 1)
      .map(name);
    const outside: string[] = [];
    for (const box of document.querySelectorAll(".lanstage-now__box")) {
      const b = box.getBoundingClientRect();
      for (const part of box.querySelectorAll(
        ".lanstage-badge, .lanstage-now__star, .lanstage-now__join",
      )) {
        const r = part.getBoundingClientRect();
        if (r.left < b.left - 0.5 || r.right > b.right + 0.5) outside.push(name(part));
      }
    }
    const boxes = [...document.querySelectorAll<HTMLElement>("[data-box]")].map((e) => {
      const r = e.getBoundingClientRect();
      return { box: e.dataset.box ?? "", top: r.top, left: r.left, right: r.right };
    });
    return {
      scrollWidth: document.documentElement.scrollWidth,
      words,
      stars,
      clipped,
      outside,
      boxes,
    };
  });

/** WCAG contrast of two sRGB colours, 0–255 a channel. */
function contrast(a: number[], b: number[]): number {
  const lum = (c: number[]) => {
    const [r = 0, g = 0, bl = 0] = c.map((v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi = 0, lo = 0] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe.skipIf(browser === undefined)("Now in every demo theme", { timeout: 300_000 }, () => {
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
    it(`draws the progress bar as drawn at ${width} px: 6 px, accent to primary, on a quiet track`, async () => {
      for (const theme of NAMES) {
        const tab = await open(viewport, theme, "now-member");
        try {
          const at = `${theme} · ${width}`;
          const box = await tab.evaluate(() => {
            const el = document.querySelector<HTMLProgressElement>(".lanstage-now__progress");
            if (el === null) throw new Error("no progress bar");
            el.max = 100;
            el.value = 50;
            const r = el.getBoundingClientRect();
            return { x: r.x, y: r.y - 4, width: r.width, height: r.height + 4 };
          });
          expect(box.height - 4, at).toBeCloseTo(6, 0);
          const png = await tab.screenshot({ clip: box });
          const seen = await tab.evaluate(
            async ([b64, gap]) => {
              const blob = await (await fetch(`data:image/png;base64,${b64}`)).blob();
              const image = await createImageBitmap(blob);
              const canvas = new OffscreenCanvas(image.width, image.height);
              const g = canvas.getContext("2d") as OffscreenCanvasRenderingContext2D;
              g.drawImage(image, 0, 0);
              const mid = Math.round(gap + (image.height - gap) / 2);
              const px = (x: number, y = mid) => [...g.getImageData(Math.round(x), y, 1, 1).data].slice(0, 3); // prettier-ignore
              const token = (name: string) => {
                const c = new OffscreenCanvas(1, 1).getContext("2d") as OffscreenCanvasRenderingContext2D; // prettier-ignore
                c.fillStyle = getComputedStyle(document.body).getPropertyValue(name);
                c.fillRect(0, 0, 1, 1);
                return [...c.getImageData(0, 0, 1, 1).data].slice(0, 3);
              };
              const w = image.width;
              return {
                start: px(w * 0.03),
                end: px(w * 0.47),
                track: px(w * 0.8),
                ground: px(w * 0.5, 1),
                accent: token("--lanstage-color-accent"),
                primary: token("--lanstage-color-primary"),
              };
            },
            [png.toString("base64"), 4] as const,
          );
          const near = (a: number[], b: number[]) =>
            Math.max(...a.map((v, i) => Math.abs(v - (b[i] ?? 0)))) <= 40;
          expect(near(seen.start, seen.accent), `${at} · starts at the accent`).toBe(true);
          expect(near(seen.end, seen.primary), `${at} · ends at the primary`).toBe(true);
          // A quiet shade of the surface: a step off the box's own colour, never a loud grey.
          const step = contrast(seen.track, seen.ground);
          expect(step, `${at} · track vs box`).toBeGreaterThan(1.03);
          expect(step, `${at} · track vs box`).toBeLessThan(1.6);
        } finally {
          await tab.close();
        }
      }
    });

    it(`says HOT NOW on the hot game's badge at ${width} px, to the eye only`, async () => {
      const tab = await open(viewport, NAMES[0] as string, "now-member");
      try {
        const mark = await tab.evaluate(() => {
          const el = document.querySelector<HTMLElement>(".lanstage-now__hotmark");
          return { seen: el?.innerText, text: el?.textContent };
        });
        // Upper case by CSS, so a screen reader still reads the words as written.
        expect(mark).toEqual({ seen: "HOT NOW", text: "Hot now" });
      } finally {
        await tab.close();
      }
    });

    it(`lays out Now at ${width} px, whole, in its order and readable`, async () => {
      for (const theme of NAMES) {
        for (const page of PAGES) {
          const tab = await open(viewport, theme, page);
          const at = `${theme} · ${page} · ${width}`;
          try {
            const m = await measure(tab);
            expect(m.scrollWidth, at).toBe(viewport.width);
            expect(m.clipped, at).toEqual([]);
            expect(m.outside, at).toEqual([]);
            const at_ = (key: string) => m.boxes.find((b) => b.box === key);
            if (width === "390") {
              const order = [...m.boxes].sort((a, b) => a.top - b.top).map((b) => b.box);
              expect(order, at).toEqual(PHONE_ORDER.filter((k) => order.includes(k)));
            } else {
              // Two columns: what is on in the first, the person's own things beside it.
              const now = at_("now");
              const side = at_(page.startsWith("now-member") ? "for-you" : "message");
              expect(now && side && side.left >= now.right, at).toBe(true);
              expect(Math.abs((now?.top ?? 0) - (side?.top ?? 0)), at).toBeLessThan(2);
            }
            expect(m.stars.length, at).toBeGreaterThan(0);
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
