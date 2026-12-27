import { describe, expect, it } from "vitest";
import {
  cutText,
  drawnParts,
  drawnShare,
  emptiestBand,
  fillLimit,
  overlapping,
  rightNowMisses,
} from "./stack/clear.mjs";

const at = (left: number, top: number, right: number, bottom: number) => ({
  left,
  top,
  right,
  bottom,
});

describe("overlapping", () => {
  it("names what a mark covers, as the corner mark covered the header's logo", () => {
    const mark = at(16, 16, 197, 88);
    expect(overlapping(mark, [at(48, 59, 184, 104), at(201, 60, 429, 103)])).toEqual([0]);
  });

  it("passes a band that only touches its neighbour, or sits in the margin above it", () => {
    expect(
      overlapping(at(903, 0, 1017, 34), [at(48, 59, 184, 104), at(1017, 0, 1100, 34)]),
    ).toEqual([]);
    expect(overlapping(at(0, 807, 1210, 879), [at(91, 879, 1210, 891)])).toEqual([]);
  });

  it("names a credit the rotation marks run through", () => {
    expect(overlapping(at(91, 913, 1210, 925), [at(49, 132, 1258, 948)])).toEqual([0]);
  });
});

// v8 rule 5 (#520): no empty band taller than a quarter of the large panel.
describe("emptiestBand", () => {
  const panel = at(49, 132, 1258, 948);
  const row = (top: number, bottom: number) => at(91, top, 600, bottom);

  it("measures the highlight without art: empty from its time down to the count", () => {
    const parts = [row(172, 210), row(230, 320), row(340, 400), row(800, 870), row(898, 906)];
    expect(emptiestBand(panel, parts)).toBeCloseTo(400 / 816, 3);
  });

  it("counts overlapping parts once and the panel's edges as empty", () => {
    expect(emptiestBand(panel, [row(132, 500), row(300, 700), row(690, 900)])).toBeCloseTo(
      48 / 816,
      3,
    );
    expect(emptiestBand(panel, [])).toBe(1);
  });

  it("clips parts to the panel, and passes a panel its band fills", () => {
    expect(emptiestBand(panel, [row(0, 560), row(560, 2000)])).toBe(0);
  });

  it("refuses a panel with no height, which would pass as no share at all (#528)", () => {
    expect(() => emptiestBand(at(49, 132, 1258, 132), [])).toThrow(/no height/);
    expect(() => emptiestBand(at(49, Number.NaN, 1258, 948), [])).toThrow(/no height/);
  });
});

// What panelFilled counts as drawn in the hero's box (#528).
describe("drawnParts", () => {
  const part = (classes: string[], over: Record<string, unknown> = {}) => ({
    extent: at(0, 100, 500, 300),
    classes,
    inArt: false,
    inFx: false,
    hidden: false,
    leaf: true,
    text: false,
    mask: "none",
    ...over,
  });

  it("counts text, leaves and the art bands, not a box that only holds others", () => {
    const parts = drawnParts([
      part(["lanstage-widget__title"], { leaf: false, text: true }),
      part(["lanstage-widget__band"], { leaf: false }),
      part(["lanstage-widget__when"], { leaf: false }),
    ]);
    expect(parts).toHaveLength(2);
  });

  it("skips the motion layers over the box, the card's art and what is hidden", () => {
    expect(drawnParts([part(["lanstage-fx-layer", "lanstage-fx-layer--sweep"], { inFx: true })])).toEqual([]); // prettier-ignore
    expect(drawnParts([part(["lanstage-widget__art"], { inArt: true })])).toEqual([]);
    expect(drawnParts([part(["lanstage-widget__title"], { hidden: true })])).toEqual([]);
  });

  it("counts the theme band down to the middle of its mask's fade, not the faded rest", () => {
    const band = ["lanstage-widget__band", "lanstage-widget__band--theme"];
    const mask = "linear-gradient(rgb(0, 0, 0) 55%, rgba(0, 0, 0, 0))";
    expect(drawnParts([part(band, { leaf: false, mask })])).toEqual([at(0, 100, 500, 255)]);
    // A band with a class that only starts like it is not the art band.
    expect(drawnParts([part(["lanstage-widget__band-name"], { leaf: false })])).toEqual([]);
  });
});

describe("drawnShare", () => {
  it("reads how far down a top-to-bottom fade stays at least half opaque", () => {
    expect(drawnShare("none")).toBe(1);
    // stage.css's band, as Chromium computes it.
    expect(drawnShare("linear-gradient(rgb(0, 0, 0) 55%, rgba(0, 0, 0, 0))")).toBeCloseTo(0.775);
    expect(drawnShare("linear-gradient(180deg, rgb(0, 0, 0) 60%, transparent)")).toBeCloseTo(0.8);
    expect(drawnShare("linear-gradient(rgb(0, 0, 0) 20%, rgba(0, 0, 0, 0) 40%)")).toBeCloseTo(0.3);
  });

  it("counts none of a band whose mask it cannot read, so a fade never passes as filled", () => {
    expect(drawnShare("radial-gradient(rgb(0, 0, 0), transparent)")).toBe(0);
    expect(drawnShare("linear-gradient(rgb(0, 0, 0) 55%, rgba(0, 0, 0, 0.5))")).toBe(0);
  });
});

// A showcase in a hero that does not grow shows its title and body whole (#528).
describe("cutText", () => {
  const box = at(49, 132, 680, 560);
  const text = (name: string, top: number, bottom: number, clipped = false) => ({
    name,
    extent: at(91, top, 640, bottom),
    scrollHeight: bottom - top + (clipped ? 40 : 8),
    clientHeight: bottom - top,
    fontSize: 40,
  });

  it("names a text that runs out of its box or is clamped short", () => {
    expect(cutText(box, [text("title", 200, 420), text("body", 430, 600)])).toEqual(["body"]);
    expect(cutText(box, [text("title", 200, 420, true), text("body", 430, 500)])).toEqual([
      "title",
    ]);
  });

  // Each text above overhangs its line box by 8 px, as a title at line height 1.05 does.
  it("passes texts drawn whole inside the box", () => {
    expect(cutText(box, [text("title", 200, 420), text("body", 430, 520)])).toEqual([]);
  });
});

// Portrait's Right now (#1665): its figures and a peak line, the rush in the online peak's place
// (live-marks.css, #1497).
describe("rightNowMisses", () => {
  const box = at(49, 1313, 1031, 1527);
  const stat = (name: string, left: number, peak = true, mark = false) => ({
    name,
    big: at(left, 1350, left + 150, 1405),
    peak: peak ? at(left, 1430, left + 150, 1495) : null,
    mark: mark ? at(left, 1440, left + 250, 1480) : null,
  });
  const drawn = [stat("online", 359, false, true), stat("in voice", 669), stat("checked in", 873, false)]; // prettier-ignore

  it("passes the figures with the voice peak, the rush taking the online peak's line", () => {
    expect(rightNowMisses(box, drawn)).toEqual([]);
  });

  it("names a peak drawn beside its rush, and no peak line at all", () => {
    expect(rightNowMisses(box, [stat("online", 359, true, true)])).toEqual([
      "the online peak shows beside its mark",
    ]);
    expect(rightNowMisses(box, [stat("online", 359, false, true), stat("checked in", 873, false)])).toEqual([
      "no peak line",
    ]);
  });

  it("names a missing figure and a part that runs out of the box", () => {
    const tall = { ...stat("in voice", 669), peak: at(669, 1480, 819, 1560) };
    expect(rightNowMisses(box, [{ ...stat("online", 359), big: null }, tall])).toEqual([
      "no online figure",
      "the in voice peak runs out of the box",
    ]);
  });
});

// #1030 (the PO, 2026-12-09): fixed type sizes may leave up to 40 % of a sparse list or of
// portrait numbers empty; every other box keeps #980's quarter.
describe("fillLimit", () => {
  const box = { list: false, rows: 0, numbers: false, portrait: false };
  it("allows 40 % for a list of one or two rows and for portrait numbers, a quarter else", () => {
    expect(fillLimit({ ...box, list: true, rows: 1 })).toBe(0.4);
    expect(fillLimit({ ...box, list: true, rows: 2 })).toBe(0.4);
    expect(fillLimit({ ...box, list: true, rows: 3 })).toBe(0.25);
    expect(fillLimit({ ...box, numbers: true, portrait: true })).toBe(0.4);
    expect(fillLimit({ ...box, numbers: true })).toBe(0.25);
    expect(fillLimit({ ...box, portrait: true, rows: 1 })).toBe(0.25);
  });
});
