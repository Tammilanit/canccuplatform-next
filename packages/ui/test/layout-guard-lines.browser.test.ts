/// <reference lib="dom" />
/**
 * The layout guard's line checks in Chromium (#1102, #1107): a rotation's foot over a chart's
 * axis, axis labels that touch or run into other text (HTML or SVG), and a header item off its
 * box's centre line each fail on a screen drawn to break the rule and pass drawn well.
 */
import type { Page } from "playwright-core";
import { afterAll, describe, expect, it } from "vitest";
import type { LayoutProblem } from "../src/layout-guard.js";
import { axisProblems, headerProblems } from "../src/layout-guard-lines.js";
import { launch } from "./chromium.js";

const browser = await launch();

const CSS = `
  body { margin: 0; font: 400 28px/1.2 sans-serif; }
  .lanstage-layout { position: relative; width: 1920px; height: 1080px; }
  .lanstage-region { position: absolute; }
  .lanstage-widget { box-sizing: border-box; position: absolute; inset: 0; padding: 24px; }
  .lanstage-widget__hours { position: absolute; left: 100px; right: 24px; bottom: 10px; height: 40px; }
  .lanstage-widget__hour { position: absolute; top: 0; font-size: 30px; line-height: 1; white-space: nowrap; }
  .lanstage-rotation { position: absolute; left: 40px; right: 40px; bottom: 30px; display: flex; gap: 10px; align-items: center; }
  .lanstage-rotation__bar { flex: 1; height: 8px; background: #888; }
  .lanstage-rotation__dot { width: 12px; height: 12px; border-radius: 50%; background: #888; }
`;

const FOOT =
  '<div class="lanstage-rotation"><span class="lanstage-rotation__bar"></span><span class="lanstage-rotation__dot"></span><span class="lanstage-rotation__dot"></span></div>';

/** The Pulse hero, 1200 × 800, drawing a chart whose hours stand at `at` (left px) each. */
const hero = (labels: [string, number][], foot = FOOT, extra = "") =>
  `<div class="lanstage-region lanstage-region--hero" data-role="hero" style="left:40px;top:140px;width:1200px;height:800px">` +
  `<div class="lanstage-widget lanstage-widget--activity_graph lanstage-is-active"><p class="lanstage-widget__title">Online · 24 h</p>${extra}` +
  `<div class="lanstage-widget__hours">${labels.map(([t, x]) => `<span class="lanstage-widget__hour" style="left:${String(x)}px">${t}</span>`).join("")}</div>` +
  `</div>${foot}</div>`;

async function found(
  check: () => LayoutProblem[],
  body: string,
  css = "",
): Promise<LayoutProblem[]> {
  if (browser === undefined) throw new Error("the suite runs only with a browser");
  const page: Page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  try {
    await page.setContent(
      `<!doctype html><html><head><style>${CSS}${css}</style></head><body><div class="lanstage-layout">${body}</div></body></html>`,
    );
    await page.evaluate(() => document.fonts.ready);
    return await page.evaluate(check);
  } finally {
    await page.close();
  }
}

const checks = (list: LayoutProblem[]) => list.map((p) => `${p.check} ${p.box}`);
const APART: [string, number][] = [
  ["12:00", 100],
  ["18:00", 400],
  ["00:00", 700],
];

describe.skipIf(browser === undefined)("the guard's line checks", { timeout: 30_000 }, () => {
  afterAll(async () => {
    await browser?.close();
  });

  it("fails the rotation's foot over a chart's hours, and passes it in a row of its own", async () => {
    const over = await found(axisProblems, hero(APART));
    expect(checks(over)).toContain("marks hero");
    expect(over.find((p) => p.check === "marks")?.element).toContain("12:00");
    const clear = FOOT.replace('class="lanstage-rotation"', 'class="lanstage-rotation" style="bottom:4px"'); // prettier-ignore
    expect(await found(axisProblems, hero(APART.map(([t, x]) => [t, x]), clear), ".lanstage-widget__hours { bottom: 40px; }")).toEqual([]); // prettier-ignore
  });

  it("fails two axis labels that touch, and passes them a gap apart", async () => {
    const lifted = ".lanstage-widget__hours { bottom: 80px; }";
    const touching = await found(axisProblems, hero([["06:00", 600], ["09:00", 682]]), lifted); // prettier-ignore
    expect(checks(touching)).toEqual(["axis hero"]);
    expect(touching[0]?.detail).toContain("09:00");
    expect(
      await found(
        axisProblems,
        hero([
          ["06:00", 600],
          ["09:00", 760],
        ]),
        lifted,
      ),
    ).toEqual([]);
  });

  it("fails an SVG axis label over other text, and passes it clear of it", async () => {
    const svg = (y: number) =>
      `<svg style="position:absolute;left:24px;top:60px" width="400" height="200"><text x="10" y="${String(y)}" font-size="30">12:00</text></svg><p style="position:absolute;left:30px;top:70px;margin:0;font-size:30px">peak 34</p>`; // prettier-ignore
    const lifted = ".lanstage-widget__hours { bottom: 80px; }";
    expect(checks(await found(axisProblems, hero(APART, FOOT, svg(40)), lifted))).toEqual(["axis hero"]); // prettier-ignore
    expect(await found(axisProblems, hero(APART, FOOT, svg(180)), lifted)).toEqual([]);
  });

  /** A header box, 900 × 100, its items in a row with `align` (a flex `align-items`). */
  const header = (align: string, items: string) =>
    `<div class="lanstage-region lanstage-region--header" data-role="header" style="left:0;top:0;width:900px;height:100px">` +
    `<div class="lanstage-widget lanstage-widget--clock lanstage-is-active" style="display:flex;flex-flow:row wrap;align-content:center;align-items:${align};gap:20px;padding:0 24px">${items}</div></div>`; // prettier-ignore
  const DATE_TIME =
    '<p class="lanstage-widget__meta" style="margin:0;font-size:24px">Sat 12 Dec</p><time class="lanstage-widget__big" style="font-size:64px">18:42</time>';

  it("fails a header item off the box's centre line, and passes them on it", async () => {
    const low = await found(headerProblems, header("baseline", DATE_TIME));
    expect(checks(low)).toEqual(["centre header"]);
    expect(low[0]?.element).toContain("Sat 12 Dec");
    const level =
      '<p class="lanstage-widget__meta" style="margin:0;font-size:40px">Sat 12 Dec</p><time class="lanstage-widget__big" style="font-size:40px">18:42</time>' +
      '<span class="lanstage-widget__chip" style="padding:4px 12px;border-radius:99px;background:#333;font-size:20px">Next 19:00</span>'; // prettier-ignore
    expect(await found(headerProblems, header("center", level))).toEqual([]);
  });

  /**
   * A chip as the screen draws it (#1740): a pill with its ground, then words of their own. Its
   * pill on the line, its words `lift` px above it, as a baseline row put Synthwave's words 3 px
   * high beside a centred pill.
   */
  const chip = (lift: number) =>
    '<span class="lanstage-widget__chip" style="display:inline-flex;align-self:center;align-items:center;gap:8px">' +
    '<span class="lanstage-widget__chip-label" style="padding:4px 12px;border-radius:99px;background:#333;font-size:20px">Food</span>' +
    `<strong class="lanstage-widget__chip-text" style="font-size:40px;position:relative;top:${String(-lift)}px">Order closes</strong>` +
    '<span class="lanstage-widget__chip-time" style="font-size:40px">20:00</span></span>';
  const LEVEL =
    '<p class="lanstage-widget__meta" style="margin:0;font-size:40px">Sat 12 Dec</p><time class="lanstage-widget__big" style="font-size:40px">18:42</time>';

  it("fails a chip's words off the centre line beside a centred pill, and passes them on it", async () => {
    const high = await found(headerProblems, header("center", chip(6) + LEVEL));
    expect(checks(high)).toEqual(["centre header"]);
    expect(high[0]?.element).toContain("Order closes");
    expect(await found(headerProblems, header("center", chip(0) + LEVEL))).toEqual([]);
  });

  it("judges a portrait screen's header, which stacks its lines, not at all", async () => {
    const portrait = ".lanstage-layout { width: 1080px; height: 1920px; }";
    expect(await found(headerProblems, header("baseline", DATE_TIME), portrait)).toEqual([]);
  });
});
