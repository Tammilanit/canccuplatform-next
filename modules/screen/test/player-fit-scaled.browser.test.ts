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
      contents: [
        'export { overflows } from "./rows-fit.js";',
        'export { fitAnnouncements, fitHeads } from "./fit-text.js";',
        'export { growRows } from "./rows-grow.js";',
        'export { fitTimelineAxis, fitTimelineForm } from "./timeline-fit.js";',
        'export { fitWho } from "./who-fit.js";',
      ].join("\n"),
      resolveDir: fileURLToPath(SRC),
      loader: "ts",
      sourcefile: "fitters.ts",
    },
    bundle: true,
    format: "iife",
    globalName: "lanstageFitters",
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
      const { overflows } = (window as unknown as { lanstageFitters: typeof import("../player/src/rows-fit.js") }).lanstageFitters; // prettier-ignore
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
const HEAD_STYLE =
  `<style>.lanstage-widget__head{display:flex;column-gap:24px;font:20px monospace}` +
  `.lanstage-widget__head>:first-child{flex:1;min-width:0;overflow:hidden;white-space:nowrap}` +
  `.lanstage-widget__head>:last-child{flex:none;white-space:nowrap}</style>`;
const headBox = (scale: number) =>
  `${HEAD_STYLE}<div class="lanstage-layout"><div class="lanstage-widget lanstage-widget--activity_graph" ` +
  `style="width:300px;transform-origin:0 0;transform:scale(${String(scale)})">` +
  `<div class="lanstage-widget__head"><span>Players online over the weekend</span>` +
  `<span>peak 34 · Fri 22:00</span></div></div></div>`;

async function stackedWidth(scale: number): Promise<string> {
  const page = await opened(headBox(scale));
  try {
    return await page.evaluate(() => {
      const { fitHeads } = (window as unknown as { lanstageFitters: typeof import("../player/src/fit-text.js") }).lanstageFitters; // prettier-ignore
      fitHeads(document.body);
      const meta = document.querySelector<HTMLElement>(".lanstage-widget__head > :last-child");
      if (meta === null) throw new Error("no peak");
      return meta.style.width;
    });
  } finally {
    await page.close();
  }
}

/**
 * A long graph heading in `role`'s region beside a short one in a box (#1329 item 33): the step
 * to meta reaches only box headings (guards.css), so only theirs may set it. The layout's step,
 * and whether the long heading wraps.
 */
async function headsOf(role: string): Promise<[string | undefined, boolean]> {
  const graph = (region: string, title: string) =>
    `<div class="lanstage-region" data-role="${region}"><div class="lanstage-widget lanstage-widget--activity_graph" style="width:300px"><div class="lanstage-widget__head"><span>${title}</span><span>peak 3</span></div></div></div>`; // prettier-ignore
  const page = await opened(
    `${HEAD_STYLE}<div class="lanstage-layout">${graph(role, "Players online over the whole weekend")}${graph("cell", "Online")}</div>`); // prettier-ignore
  try {
    return await page.evaluate(() => {
      const { fitHeads } = (window as unknown as { lanstageFitters: typeof import("../player/src/fit-text.js") }).lanstageFitters; // prettier-ignore
      const layout = document.querySelector<HTMLElement>(".lanstage-layout");
      if (layout === null) throw new Error("no layout");
      fitHeads(layout);
      const title = document.querySelector(".lanstage-widget__head > span");
      return [layout.dataset.headsStep, title?.hasAttribute("data-wrap") === true];
    });
  } finally {
    await page.close();
  }
}

const SCALES = [1, 0.94, 0.5];
type Fitter = "fitAnnouncements" | "growRows" | "fitTimelineAxis" | "fitTimelineForm" | "fitWho";

/** The `attr` that `fit` leaves on `selector`, fitting the page drawn at each of SCALES. */
async function fittedAt(
  fixture: (scale: number) => string,
  fit: Fitter,
  selector: string,
  attr: string,
): Promise<(string | null)[]> {
  return Promise.all(
    SCALES.map(async (scale) => {
      const page = await opened(fixture(scale));
      try {
        return await page.evaluate(
          ([f, sel, a]) => {
            const all = (window as unknown as { lanstageFitters: Record<string, (root: ParentNode) => void> }).lanstageFitters; // prettier-ignore
            all[f]?.(document.body);
            const el = document.querySelector(sel);
            if (el === null) throw new Error(`no ${sel}`);
            return el.getAttribute(a);
          },
          [fit, selector, attr] as const,
        );
      } finally {
        await page.close();
      }
    }),
  );
}

/** A widget of `type` in a box region, drawn from its top left at `scale`. */
const inRegion = (scale: number, type: string, style: string, inner: string, sheet = "") =>
  `<style>p,ul{margin:0;padding:0;list-style:none}${sheet}</style>` +
  `<div class="lanstage-region" data-role="cell"><div id="box" class="lanstage-widget ` +
  `lanstage-widget--${type}" style="position:absolute;left:0;top:0;box-sizing:border-box;` +
  `overflow:hidden;transform-origin:0 0;transform:scale(${String(scale)});${style}">${inner}</div></div>`;

/** 40 px of padding round 120 px of room, as listBox: a part 119 px high ends inside it. */
const PADDED = "width:400px;height:200px;padding:40px";
/** An empty run of text `w` px wide, the same in any font. */
const run = (w: number) =>
  `<span style="display:inline-block;width:${String(w)}px;height:10px"></span>`;
const CLAMP = "[data-clamp]{display:-webkit-box;-webkit-box-orient:vertical;overflow:hidden}";

/** An hour's time on the axis every 70.4 px, 60 px wide: 10.4 px apart, over the 10 px gap. */
const axis = (scale: number) =>
  inRegion(scale, "agenda_timeline", "width:400px;height:100px",
    `<div class="lanstage-widget__axis" style="position:relative;height:30px">${[0, 1, 2, 3]
      .map((i) => `<span class="lanstage-widget__tick" style="position:absolute;left:${String(i * 70.4)}px;width:0;white-space:nowrap;font-size:20px">${run(60)}</span>`) // prettier-ignore
      .join("")}</div>`); // prettier-ignore

/** A stair row of ten 40 px columns: a bar over the first three, a 200 px name cut in the fourth. */
const stair = (scale: number) =>
  inRegion(scale, "agenda_timeline", "width:400px;height:100px",
    `<ul class="lanstage-widget__stair"><li><span class="lanstage-widget__block"></span>` +
      `<span class="lanstage-widget__stair-label">${run(200)}</span></li></ul>`,
    ".lanstage-widget__stair>li{display:grid;grid-template-columns:repeat(10,40px)}" +
      ".lanstage-widget__block{grid-column:1/4;grid-row:1;height:20px}" +
      ".lanstage-widget__stair-label{grid-column:4/5;grid-row:1;overflow:hidden;white-space:nowrap}"); // prettier-ignore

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

  it("a heading too long in a box steps every box's heading; a full screen's only wraps", async () => {
    expect(await headsOf("cell")).toEqual(["meta", true]);
    expect(await headsOf("full")).toEqual([undefined, true]);
  });

  it("an announcement whose body ends inside the card keeps its size, scaled or not", async () => {
    const card = (s: number) =>
      inRegion(s, "announcement", PADDED, '<div style="height:119px"></div>');
    expect(await fittedAt(card, "fitAnnouncements", "#box", "data-lanstage-down")).toEqual([
      "0",
      "0",
      "0",
    ]);
  });

  it("Right now's numbers that end inside the box keep their size, scaled or not", async () => {
    const stats = (s: number) =>
      inRegion(
        s,
        "stats",
        PADDED,
        '<div class="lanstage-widget__stat" style="height:119px">12</div>',
      );
    expect(await fittedAt(stats, "fitAnnouncements", "#box", "data-lanstage-down")).toEqual([
      "0",
      "0",
      "0",
    ]);
  });

  it("the food box's note keeps the lines it has room for, scaled or not", async () => {
    // Four 20 px lines in 70 px: three fit; a scaled count would start at two.
    const food = (s: number) => inRegion(s, "food_status", "width:400px;height:70px;line-height:20px;font-size:16px", '<p class="lanstage-widget__detail">a<br>b<br>c<br>d</p>', CLAMP); // prettier-ignore
    expect(await fittedAt(food, "fitAnnouncements", ".lanstage-widget__detail", "style")).toEqual(Array(3).fill("-webkit-line-clamp: 3;")); // prettier-ignore
  });

  it("a lone game whose name runs 1.5 px past its row does not grow, scaled or not", async () => {
    const games = (s: number) => inRegion(s, "top_games", "width:300px;height:200px", `<ul><li class="lanstage-widget__row" style="width:200px"><span class="lanstage-widget__name" style="display:inline-block;width:201.5px">Kestrel</span></li></ul>`); // prettier-ignore
    expect(await fittedAt(games, "growRows", "#box", "data-rows-grown")).toEqual([
      null,
      null,
      null,
    ]);
  });

  // #1329 item 23: the Dashboard's strip hides a list's rows after its first (dashboard.css), so
  // two games there are a full list on one line, never two rows to grow.
  it("a list whose look hides a row does not grow, scaled or not", async () => {
    const two = (hidden: string) => (s: number) => inRegion(s, "top_games", "width:300px;height:200px", `<ul><li class="lanstage-widget__row"><span class="lanstage-widget__name">Kestrel</span></li><li class="lanstage-widget__row" style="${hidden}"><span class="lanstage-widget__name">Osprey</span></li></ul>`); // prettier-ignore
    expect(await fittedAt(two(""), "growRows", "#box", "data-rows-grown")).toEqual(["", "", ""]);
    expect(await fittedAt(two("display:none"), "growRows", "#box", "data-rows-grown")).toEqual([
      null,
      null,
      null,
    ]);
  });

  it("the axis keeps every hour's time when they stand apart, scaled or not", async () => {
    expect(await fittedAt(axis, "fitTimelineAxis", ".lanstage-widget__tick:nth-child(2)", "class")).toEqual(Array(3).fill("lanstage-widget__tick")); // prettier-ignore
  });

  it("a stair's cut name takes the room after its bar, scaled or not", async () => {
    expect(await fittedAt(stair, "fitTimelineForm", ".lanstage-widget__stair-label", "style")).toEqual(Array(3).fill("grid-column: 4 / 11; text-align: start;")); // prettier-ignore
  });

  it("Playing now's nicks fold where the first two do not fit, scaled or not", async () => {
    // who-fit.ts measures only scroll and client sizes, layout px at any scale: this holds it so.
    const who = (s: number) => inRegion(s, "now_playing", "width:300px;height:200px", `<div class="lanstage-widget__who"><span class="lanstage-widget__nicks" style="display:block;width:100px;overflow:hidden;white-space:nowrap">${run(150)}</span><span class="lanstage-widget__who-folded"></span></div>`); // prettier-ignore
    expect(await fittedAt(who, "fitWho", ".lanstage-widget__who", "data-who-folded")).toEqual([
      "",
      "",
      "",
    ]);
  });
});
