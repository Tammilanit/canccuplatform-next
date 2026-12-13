/// <reference lib="dom" />
/**
 * The fitters measured mid-entrance (#1188, the review of #1199): Arcade's entrance draws a new box
 * at `scale(0.94)` (screen.css) in the tick that fits it. Rects are drawn sizes, padding and
 * widths set in px are layout sizes, so a fitter that mixes them decides on a box that is not the
 * one drawn once the entrance is over: a list's rows near its foot counted as past it, a graph
 * head's stacked peak set 6 % too narrow and kept by its key.
 */
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { afterAll, describe, expect, it } from "vitest";
import type { Page } from "playwright-core";
import { launch } from "./player-browser.js";

const SRC = new URL("../player/src/", import.meta.url);

const browser = await launch();
afterAll(async () => {
  await browser?.close();
});

/** Only the fitters under test, so the page holds no player sheets to blur what they measure. */
async function fitters(): Promise<string> {
  const out = await build({
    stdin: {
      contents:
        'export { overflows } from "./rows-fit.js";\nexport { fitHeads } from "./fit-text.js";',
      resolveDir: fileURLToPath(SRC),
      loader: "ts",
      sourcefile: "fitters.ts",
    },
    bundle: true,
    format: "iife",
    globalName: "canccuFitters",
    write: false,
    target: "chrome109",
    logLevel: "silent",
  });
  return out.outputFiles[0]?.text ?? "";
}

const code = browser === undefined ? undefined : await fitters();

async function opened(html: string): Promise<Page> {
  if (browser === undefined || code === undefined) throw new Error("no browser");
  const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
  await page.setContent(`<!doctype html><html><body style="margin:0">${html}</body></html>`);
  await page.addScriptTag({ content: code });
  return page;
}

/** A box with 40 px of padding round 120 px of room, holding one row `row` px high. */
const listBox = (row: number, scale: number) =>
  `<div id="box" style="position:absolute;left:0;top:0;width:400px;height:200px;padding:40px;` +
  `box-sizing:border-box;overflow:hidden;transform-origin:0 0;transform:scale(${String(scale)})">` +
  `<ul style="margin:0;padding:0;list-style:none"><li style="height:${String(row)}px">Row</li></ul>` +
  `</div>`;

async function overflowsAt(row: number, scale: number): Promise<boolean> {
  const page = await opened(listBox(row, scale));
  try {
    return await page.evaluate(() => {
      const { overflows } = (window as unknown as { canccuFitters: typeof import("../player/src/rows-fit.js") }).canccuFitters; // prettier-ignore
      const box = document.getElementById("box");
      if (box === null) throw new Error("no box");
      return overflows(box);
    });
  } finally {
    await page.close();
  }
}

/**
 * A graph head whose heading runs past its row, so its peak stacks in two lines. The head's look
 * is a sheet's: fitHeads clears its parts' own styles before it measures.
 */
const headBox = (scale: number) =>
  `<style>.canccu-widget__head{display:flex;column-gap:24px;font:20px monospace}` +
  `.canccu-widget__head>:first-child{flex:1;min-width:0;overflow:hidden;white-space:nowrap}` +
  `.canccu-widget__head>:last-child{flex:none;white-space:nowrap}</style>` +
  `<div class="canccu-layout"><div class="canccu-widget canccu-widget--activity_graph" ` +
  `style="width:300px;transform-origin:0 0;transform:scale(${String(scale)})">` +
  `<div class="canccu-widget__head"><span>Players online over the weekend</span>` +
  `<span>peak 34 · Fri 22:00</span></div></div></div>`;

async function stackedWidth(scale: number): Promise<string> {
  const page = await opened(headBox(scale));
  try {
    return await page.evaluate(() => {
      const { fitHeads } = (window as unknown as { canccuFitters: typeof import("../player/src/fit-text.js") }).canccuFitters; // prettier-ignore
      fitHeads(document.body);
      const meta = document.querySelector<HTMLElement>(".canccu-widget__head > :last-child");
      if (meta === null) throw new Error("no peak");
      return meta.style.width;
    });
  } finally {
    await page.close();
  }
}

describe.skipIf(browser === undefined)("fitters measured during a scaled entrance", () => {
  it("a list's row that ends inside the content area fits, scaled or not", async () => {
    expect(await overflowsAt(110, 1)).toBe(false);
    expect(await overflowsAt(110, 0.5)).toBe(false);
    expect(await overflowsAt(110, 0.94)).toBe(false);
  });

  it("a list's row that ends in the padding runs past, scaled or not", async () => {
    expect(await overflowsAt(125, 1)).toBe(true);
    expect(await overflowsAt(125, 0.5)).toBe(true);
  });

  it("a graph head's stacked peak gets its unscaled width", async () => {
    const plain = await stackedWidth(1);
    expect(plain).toMatch(/^\d+px$/);
    expect(await stackedWidth(0.94)).toBe(plain);
  });
});
