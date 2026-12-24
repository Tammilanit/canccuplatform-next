/// <reference lib="dom" />
/**
 * The hub's one menu (#1555) in each of the eight demo themes, its tokens and its CSS compiled as
 * theming publishes them, in Chromium at 390 and 1280 px: the same bar at the same place and size
 * as without a theme, every label whole, nothing pushed sideways (the fit), and every label
 * readable on what it sits on (the contrast, WCAG AA for its size).
 */
import { readFile, readdir } from "node:fs/promises";
import type { Page } from "playwright-core";
import { afterAll, describe, expect, it } from "vitest";
import { hubBar } from "@lanstage/ui";
import { compileCss } from "../src/css.js";
import { parseManifest } from "../src/manifest.js";
import { manifestCss, manifestTokens } from "../src/tokens.js";
import { launch } from "./chromium.js";

const browser = await launch();
const THEMES = new URL("../../../events/demo/themes/", import.meta.url);
const UI_CSS = await readFile(new URL("../node_modules/@lanstage/ui/ui.css", import.meta.url), "utf8"); // prettier-ignore
const NAMES = (await readdir(THEMES, { withFileTypes: true }))
  .filter((d) => d.isDirectory())
  .map((d) => d.name)
  .sort();

const PHONE = { width: 390, height: 844 };
const DESK = { width: 1280, height: 800 };
const BAR = String(
  hubBar({
    event: { name: "Demo Event" },
    current: "games",
    session: { rights: new Set(["agenda.crew.read"]) },
    signIn: "/admin/sign-in",
  }),
);

/** The theme's token CSS and its compiled CSS, as theming serves them; none for no theme. */
async function look(name: string | null): Promise<string> {
  if (name === null) return "";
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
  // The theme's pictures are not needed to measure the bar: each url() leads nowhere.
  return `${manifestCss(m, manifestTokens(m))}\n${compileCss(files, () => "data:,")}`;
}

async function open(viewport: typeof PHONE, theme: string | null): Promise<Page> {
  if (browser === undefined) throw new Error("the suite runs only with a browser");
  const page = await browser.newPage({ viewport, isMobile: viewport.width < 500 });
  const rows = Array.from({ length: 40 }, (_, i) => `<p>Row ${i}</p>`).join("");
  await page.setContent(
    `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>${UI_CSS}</style><style>${await look(theme)}</style></head><body class="lanstage-page lanstage-surface lanstage-surface--hub">${BAR}<main class="lanstage-main">${rows}</main></body></html>`, // prettier-ignore
  );
  return page;
}

interface Measure {
  bar: { top: number; bottom: number; height: number };
  items: { id: string; top: number; height: number; whole: boolean; contrast: number }[];
  scrollWidth: number;
}

/** Where the bar and each shown entry sit, whether its label is whole, and its contrast. */
const measure = (page: Page): Promise<Measure> =>
  page.evaluate(() => {
    const ctx = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
    if (ctx === null) throw new Error("no canvas");
    const rgba = (colour: string): number[] => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = colour;
      ctx.fillRect(0, 0, 1, 1);
      return [...ctx.getImageData(0, 0, 1, 1).data].map((v, i) => (i === 3 ? v / 255 : v));
    };
    // The colour under an element: its own background over its ancestors', down to the page's.
    const ground = (el: Element | null): number[] => {
      const layers: number[][] = [];
      for (let e = el; e !== null; e = e.parentElement) {
        const c = rgba(getComputedStyle(e).backgroundColor);
        layers.push(c);
        if ((c[3] ?? 0) >= 1) break;
      }
      let out = [255, 255, 255];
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
    const bar = document.querySelector(".lanstage-hubbar");
    if (bar === null) throw new Error("no bar");
    const items = [...document.querySelectorAll(".lanstage-hubbar__item")]
      .filter((e) => e.checkVisibility())
      .map((e) => {
        const label = e.querySelector("span:last-child");
        const r = e.getBoundingClientRect();
        const text = rgba(getComputedStyle(e).color);
        return {
          id: (e as HTMLElement).dataset.hub ?? "",
          top: Math.round(r.top),
          height: Math.round(r.height),
          whole: label !== null && label.scrollWidth <= label.clientWidth + 1,
          contrast: ratio(text, ground(e)),
        };
      });
    const b = bar.getBoundingClientRect();
    return {
      bar: { top: Math.round(b.top), bottom: Math.round(b.bottom), height: Math.round(b.height) },
      items,
      scrollWidth: document.documentElement.scrollWidth,
    };
  });

describe.skipIf(browser === undefined)(
  "the hub's menu in every demo theme",
  { timeout: 120_000 },
  () => {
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
      it(`keeps one bar at ${width} px: the same place and size, whole labels, readable`, async () => {
        const plain = await open(viewport, null);
        const base = await measure(plain);
        await plain.close();
        expect(base.items.map((i) => i.id)).toEqual(
          width === "390"
            ? ["now", "schedule", "games", "more"]
            : ["now", "schedule", "games", "food", "play", "more"],
        );
        for (const name of NAMES) {
          const page = await open(viewport, name);
          try {
            const m = await measure(page);
            expect(m.scrollWidth, name).toBe(viewport.width);
            expect(
              m.items.map((i) => i.id),
              name,
            ).toEqual(base.items.map((i) => i.id));
            if (width === "390") {
              expect(m.bar.bottom, name).toBe(viewport.height);
              expect(Math.abs(m.bar.height - base.bar.height), name).toBeLessThanOrEqual(1);
            }
            for (const [i, item] of m.items.entries()) {
              const at = `${name} · ${item.id}`;
              expect(Math.abs(item.height - (base.items[i]?.height ?? 0)), at).toBeLessThanOrEqual(
                2,
              );
              expect(item.top, at).toBe(m.items[0]?.top);
              expect(item.whole, at).toBe(true);
              expect(item.contrast, at).toBeGreaterThanOrEqual(4.5);
            }
          } finally {
            await page.close();
          }
        }
      });
    }
  },
);
