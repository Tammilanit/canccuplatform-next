// The hand-over by runs (#416, #984) and the run of show's column (#1088): a waiting box's cells
// go to the box beside it, above or below it, never over another box (#1121).
import { describe, expect, it } from "vitest";
import type { LayoutRegion } from "../src/compose/layouts.js";
import { foldedLine, handedOver } from "../src/compose/waiting.js";
import { areas, at, box, build, overlapping } from "./waiting-kit.js";
import { mirrored } from "./waiting-props-kit.js";

describe("the hand-over by runs", () => {
  it("gives a run to the box beside it, on either side, else to the background", () => {
    const regions = [
      box("a", at(1, 1, 4, 4)),
      box("w1", at(5, 1, 4, 4)),
      box("w2", at(9, 1, 4, 4)),
      box("w3", at(1, 5, 4, 4)),
      box("b", at(5, 5, 8, 4)),
      box("w4", at(1, 9, 12, 4)),
    ];
    const out = handedOver(regions, new Set(["w1", "w2", "w3", "w4"]));
    expect(Object.fromEntries(out.map((r) => [r.id, r.area]))).toEqual({
      a: at(1, 1, 12, 4),
      b: at(1, 5, 12, 4),
    });
  });

  it("does not depend on the regions' order, and a box between two runs takes both", () => {
    const regions = [
      box("w1", at(1, 1, 3, 6)),
      box("mid", at(4, 1, 3, 6)),
      box("w2", at(7, 1, 3, 6)),
      box("w3", at(10, 1, 3, 6)),
    ];
    const ids = new Set(["w1", "w2", "w3"]);
    const forward = handedOver(regions, ids);
    const backward = handedOver([...regions].reverse(), ids);
    expect(forward.map((r) => r.area)).toEqual([at(1, 1, 12, 6)]);
    expect(backward.map((r) => r.area)).toEqual([at(1, 1, 12, 6)]);
  });

  it("joins only boxes over exactly the same rows and of the same layer", () => {
    const regions = [
      box("a", at(1, 1, 4, 6)),
      box("w1", at(5, 1, 4, 6)),
      box("w2", at(9, 1, 4, 5)),
      box("top", at(9, 1, 4, 6), 1),
    ];
    const out = handedOver(regions, new Set(["w1", "w2"]));
    expect(Object.fromEntries(out.map((r) => [r.id, r.area]))).toEqual({
      a: at(1, 1, 8, 6),
      top: at(9, 1, 4, 6),
    });
  });

  it("stacked (#984): gives a run with no box beside it to the box above, else below", () => {
    // A portrait layout's boxes span its width: no run there has a box beside it.
    const regions = [
      box("hero", at(1, 1, 6, 6)),
      box("w1", at(1, 7, 6, 3)),
      box("w2", at(1, 10, 6, 2)),
      box("venue", at(1, 12, 6, 2)),
      box("w3", at(1, 14, 6, 2)),
      box("ticker", at(1, 16, 6, 1)),
    ];
    const out = handedOver(regions, new Set(["w1", "w2", "w3"]), true);
    expect(Object.fromEntries(out.map((r) => [r.id, r.area]))).toEqual({
      hero: at(1, 1, 6, 11),
      venue: at(1, 12, 6, 4),
      ticker: at(1, 16, 6, 1),
    });
    // Not stacked, the runs go to the background as before.
    expect(handedOver(regions, new Set(["w1", "w2", "w3"])).map((r) => r.area)).toEqual([
      at(1, 1, 6, 6),
      at(1, 12, 6, 2),
      at(1, 16, 6, 1),
    ]);
  });

  it("stacked: a box beside the run still goes first, and only exactly its columns take it", () => {
    const regions = [
      box("top", at(1, 1, 6, 4)),
      box("left", at(1, 5, 3, 4)),
      box("w1", at(4, 5, 3, 4)),
      box("w2", at(1, 9, 4, 4)),
      box("foot", at(1, 13, 6, 4)),
    ];
    const out = handedOver(regions, new Set(["w1", "w2"]), true);
    expect(Object.fromEntries(out.map((r) => [r.id, r.area]))).toEqual({
      top: at(1, 1, 6, 4),
      left: at(1, 5, 6, 4),
      foot: at(1, 13, 6, 4),
    });
  });

  // #1121: matched on its first area, the rail took voice's column and the run on its left both,
  // and grew to cols 1–12 × rows 2–11 over the hero and online. Matched on its area as grown,
  // it takes the run on its left, the only box over exactly that run's rows (the runs are offered
  // all at once, #1166), and online takes voice: no cell left blank.
  it("never grows a box over another: a taker is matched on its area as grown so far", () => {
    const blank = { idle: "blank" };
    const regions = build({ regions: { online: blank } }, { showcase: "keep" });
    expect(regions.some((r) => ["voice", "top_games", "right_now"].includes(r.id))).toBe(false);
    expect(overlapping(regions)).toEqual([]);
    expect(areas(regions)).toMatchObject({
      hero: at(1, 2, 4, 5),
      online: at(5, 2, 8, 5),
      rail: at(1, 7, 12, 5),
    });
  });

  it("matches a taker on its grown area in the stacked pass too", () => {
    const regions = [
      box("top", at(1, 1, 3, 4)),
      box("w1", at(4, 1, 3, 4)),
      box("w2", at(1, 5, 3, 4)),
      box("b", at(4, 5, 2, 3)),
    ];
    // The top box took w1 on its right, so it no longer spans exactly w2's columns.
    const out = handedOver(regions, new Set(["w1", "w2"]), true);
    expect(overlapping(out)).toEqual([]);
    expect(Object.fromEntries(out.map((r) => [r.id, r.area]))).toEqual({
      top: at(1, 1, 6, 4),
      b: at(4, 5, 2, 3),
    });
  });

  it("stacked, b over w1's columns (#1178): top takes w2 and b takes w1, nothing blank", () => {
    const regions = [
      box("top", at(1, 1, 3, 4)),
      box("w1", at(4, 1, 3, 4)),
      box("w2", at(1, 5, 3, 4)),
      box("b", at(4, 5, 3, 3)),
    ];
    const out = handedOver(regions, new Set(["w1", "w2"]), true);
    expect(Object.fromEntries(out.map((r) => [r.id, r.area]))).toEqual({
      top: at(1, 1, 3, 8),
      b: at(4, 1, 3, 7),
    });
  });

  it("hands two waiting boxes the same whichever comes first in the regions (#1151)", () => {
    const [x, s] = [box("X", at(1, 1, 4, 4)), box("S", at(5, 9, 4, 4))];
    const [w1, w2] = [box("W1", at(5, 1, 4, 4)), box("W2", at(5, 5, 4, 4))];
    const hand = (regions: LayoutRegion[]) =>
      Object.fromEntries(
        handedOver(regions, new Set(["W1", "W2"]), false, (r) => r.id === "S").map((r) => [r.id, r.area]), // prettier-ignore
      );
    expect(hand([x, w1, w2, s])).toEqual({ X: at(1, 1, 8, 4), S: at(5, 5, 4, 8) });
    expect(hand([x, w2, w1, s])).toEqual(hand([x, w1, w2, s]));
  });

  it("offers a box grown in the stacked pass the runs it now matches beside it (#1159)", () => {
    const regions = [
      box("t", at(1, 1, 6, 4)),
      box("s", at(1, 5, 6, 2)),
      box("r", at(7, 1, 6, 6)),
      box("u", at(1, 7, 12, 10)),
    ];
    // t took s below it, so it spans r's rows: r goes to it, not to a blank band.
    for (const order of [regions, [...regions].reverse()]) {
      const out = handedOver(order, new Set(["s", "r"]), true);
      expect(overlapping(out)).toEqual([]);
      expect(Object.fromEntries(out.map((r) => [r.id, r.area]))).toEqual({
        t: at(1, 1, 12, 6),
        u: at(1, 7, 12, 10),
      });
    }
  });

  it("gives a run between two boxes to the bigger, then the first by id (#1166)", () => {
    // Left first followed the layout's side: mirrored, the other box took the run.
    const grown = (left: number, right: number) => {
      const regions = [box("b", at(1, 1, left, 4)), box("w", at(left + 1, 1, 2, 4)), box("a", at(left + 3, 1, right, 4))]; // prettier-ignore
      return Object.fromEntries(handedOver(regions, new Set(["w"])).map((r) => [r.id, r.area]));
    };
    expect(grown(3, 5)).toEqual({ b: at(1, 1, 3, 4), a: at(4, 1, 7, 4) });
    expect(grown(5, 3)).toEqual({ b: at(1, 1, 7, 4), a: at(8, 1, 3, 4) });
    expect(grown(4, 4)).toEqual({ b: at(1, 1, 4, 4), a: at(5, 1, 6, 4) });
  });

  it("grows a box offered runs both ways the way of the bigger run; the other waits (#1166)", () => {
    // `show` takes `w1` above it or `w2` beside it, not both at once: it takes the bigger, `w2`,
    // and `w1` then goes to `side`, the box beside it, rather than to the background.
    const regions = [
      box("side", at(1, 1, 6, 3)),
      box("w1", at(7, 1, 3, 3)),
      box("w2", at(1, 4, 6, 6)),
      box("show", at(7, 4, 3, 6)),
    ];
    for (const order of [regions, [...regions].reverse()]) {
      const out = handedOver(order, new Set(["w1", "w2"]), false, (r) => r.id === "show");
      expect(Object.fromEntries(out.map((r) => [r.id, r.area]))).toEqual({
        side: at(1, 1, 9, 3),
        show: at(1, 4, 9, 6),
      });
    }
  });

  it("returns the regions as they are when nothing waits", () => {
    const regions = [box("a", at(1, 1, 12, 12))];
    expect(handedOver(regions, new Set())).toBe(regions);
  });
});

// #1177: a greedy choice, run by run, left cells blank that another choice draws. The hand-over
// is chosen over the whole layout: the most cells drawn, the rules' order only on a tie.
describe("the hand-over leaves the fewest cells blank", () => {
  const drawnCells = (out: readonly LayoutRegion[]) =>
    out.reduce((sum, r) => sum + r.area.columns * r.area.rows, 0);

  it("gives a run between two runs of show to the one that leaves no other run blank", () => {
    // t taking v above it would grow over rows 3–12, and h beside it would find no taker.
    const regions = [
      box("u", at(1, 1, 4, 2)),
      box("v", at(1, 3, 4, 3)),
      box("x", at(5, 1, 8, 5)),
      box("t", at(1, 6, 4, 7)),
      box("h", at(5, 6, 1, 7)),
      box("y", at(6, 6, 7, 3)),
      box("z", at(6, 9, 7, 4)),
    ];
    const show = (r: { id: string }) => r.id === "u" || r.id === "t";
    const out = handedOver(regions, new Set(["v", "h"]), false, show);
    expect(drawnCells(out)).toBe(144);
    expect(Object.fromEntries(out.map((r) => [r.id, r.area]))).toMatchObject({
      u: at(1, 1, 4, 5),
      t: at(1, 6, 5, 7),
    });
  });

  it("stacked: gives a cell to the box that cannot take the band, not to the one that can", () => {
    // b taking w1 beside it would span columns 2–6, no longer the band's: the band left blank.
    const regions = [
      box("a", at(1, 1, 1, 1)),
      box("w1", at(2, 1, 1, 1)),
      box("b", at(3, 1, 4, 1)),
      box("l", at(1, 2, 2, 15)),
      box("band", at(3, 2, 4, 9)),
      box("c1", at(3, 11, 2, 6)),
      box("c2", at(5, 11, 2, 6)),
    ];
    const out = handedOver(regions, new Set(["w1", "band"]), true);
    expect(drawnCells(out)).toBe(96);
    expect(overlapping(out)).toEqual([]);
    expect(Object.fromEntries(out.map((r) => [r.id, r.area]))).toMatchObject({
      a: at(1, 1, 2, 1),
      b: at(3, 1, 4, 10),
    });
  });
});

// The box merge (#1088, frame 01c): the run of show is a list that takes its column, from a box
// that waits or from the coming hours stacked on it; a box with content is never hidden.
describe("the run of show takes its column", () => {
  it("is handed a waiting run over its own columns first, before a box beside the run", () => {
    const regions = [
      box("a", at(1, 1, 8, 6)),
      box("b", at(1, 7, 8, 6)),
      box("w1", at(9, 1, 4, 6)),
      box("show", at(9, 7, 4, 6)),
    ];
    const out = handedOver(regions, new Set(["w1"]), false, (r) => r.id === "show");
    expect(Object.fromEntries(out.map((r) => [r.id, r.area]))).toEqual({
      a: at(1, 1, 8, 6),
      b: at(1, 7, 8, 6),
      show: at(9, 1, 4, 12),
    });
  });

  it("folds the coming hours stacked on the run of show into it: one box, both pages", () => {
    const line = { widgets: [{ widget: "agenda_timeline" }] };
    const blank = { idle: "blank" };
    const kept = { online: blank, top_games: blank, right_now: blank };
    const regions = build({ regions: { ...kept, voice: line } });
    expect(areas(regions)).toMatchObject({ rail: at(9, 2, 4, 10) });
    expect(regions.some((r) => r.id === "voice")).toBe(false);
  });

  it("leaves a box with other content where it is", () => {
    const blank = { idle: "blank" };
    const kept = { online: blank, top_games: blank, right_now: blank };
    const regions = build({ regions: { ...kept, voice: { widgets: [{ widget: "clock" }] } } });
    expect(areas(regions)).toMatchObject({ voice: at(9, 2, 4, 5) });
  });
});

// Found by the property tests (#1154, compose-waiting-props.test.ts): the result followed the
// order the regions came in.
describe("the hand-over does not follow the regions' order", () => {
  const show = (r: { id: string }) => r.id.startsWith("show");
  const both = <T>(regions: T[]): [T[], T[]] => [regions, [...regions].reverse()];

  it("takes runs that start in one column top first, whichever box comes first", () => {
    // The lower run makes the run of show as wide as the upper one, which it then takes as its
    // column: the runs are tried again after each growth (#1159).
    for (const regions of both([
      box("w1", at(1, 1, 8, 5)),
      box("w2", at(1, 6, 4, 5)),
      box("show", at(5, 6, 4, 5)),
    ])) {
      const out = handedOver(regions, new Set(["w1", "w2"]), false, show);
      expect(out.map((r) => r.area)).toEqual([at(1, 1, 8, 10)]);
    }
  });

  it("takes every waiting run stacked on it, above or below, not only the nearest (#1159)", () => {
    for (const [regions, want] of [
      [[box("w1", at(1, 1, 6, 2)), box("w2", at(1, 3, 6, 2)), box("show", at(1, 5, 6, 12))], at(1, 1, 6, 16)], // prettier-ignore
      [[box("show", at(1, 1, 6, 12)), box("w1", at(1, 13, 6, 2)), box("w2", at(1, 15, 6, 2))], at(1, 1, 6, 16)], // prettier-ignore
    ] as const) {
      for (const order of both([...regions])) {
        const out = handedOver(order, new Set(["w1", "w2"]), false, show);
        expect(out.map((r) => r.area)).toEqual([want]);
      }
    }
  });

  it("gives a run between two runs of show to the one above it", () => {
    for (const regions of both([
      box("show-top", at(1, 1, 6, 8)),
      box("w1", at(1, 9, 6, 1)),
      box("show-foot", at(1, 10, 6, 7)),
    ])) {
      const out = handedOver(regions, new Set(["w1"]), true, show);
      expect(Object.fromEntries(out.map((r) => [r.id, r.area]))).toEqual({
        "show-top": at(1, 1, 6, 9),
        "show-foot": at(1, 10, 6, 7),
      });
    }
  });
});

// #1166: the hand-over is one rule run until nothing changes, so a layout mirrored gives the
// result mirrored, whichever box a fixed sequence of passes would have reached first.
describe("the hand-over mirrors with the layout", () => {
  const grid = { columns: 12, rows: 16 };
  const show = (r: { id: string }) => r.id === "show";
  const flip = (regions: readonly LayoutRegion[], axis: "rows" | "columns") =>
    regions.map((r) => ({ ...r, area: mirrored(r.area, grid, axis) }));
  const flipped = (want: Record<string, ReturnType<typeof at>>, axis: "rows" | "columns") =>
    Object.fromEntries(Object.entries(want).map(([id, a]) => [id, mirrored(a, grid, axis)]));

  it.each([
    {
      name: "a box grown down by a run takes the run beside it (stacked)",
      regions: [box("t", at(1, 1, 6, 4)), box("s", at(1, 5, 6, 2)), box("r", at(7, 1, 6, 6)), box("u", at(1, 7, 12, 10))], // prettier-ignore
      waiting: ["s", "r"],
      stacked: true,
      want: { t: at(1, 1, 12, 6), u: at(1, 7, 12, 10) },
    },
    {
      name: "a run goes to the run of show over it, the run beyond to the box beside it",
      regions: [box("w1", at(1, 1, 6, 2)), box("w2", at(1, 3, 6, 2)), box("show", at(1, 5, 6, 12)), box("x", at(7, 1, 6, 2))], // prettier-ignore
      waiting: ["w1", "w2"],
      stacked: false,
      want: { show: at(1, 3, 6, 14), x: at(1, 1, 12, 2) },
    },
  ])("$name, and mirrored each way", ({ regions, waiting, stacked, want }) => {
    const hand = (rs: readonly LayoutRegion[]) =>
      Object.fromEntries(
        handedOver(rs, new Set(waiting), stacked, show).map((r) => [r.id, r.area]),
      );
    expect(hand(regions)).toEqual(want);
    for (const axis of ["rows", "columns"] as const) {
      expect(hand(flip(regions, axis)), axis).toEqual(flipped(want, axis));
    }
  });
});

describe("the coming hours fold by place, not by the regions' order (#1154)", () => {
  const line = (id: string, area: ReturnType<typeof at>) => ({
    ...box(id, area),
    widgets: [{ widget: "agenda_timeline" }],
  });
  const show = (id: string, area: ReturnType<typeof at>) => ({
    ...box(id, area),
    widgets: [{ widget: "agenda_now" }],
  });
  const grid = { columns: 6, rows: 16 };
  const fold = (regions: LayoutRegion[]) =>
    Object.fromEntries(foldedLine(regions, (r) => r.widgets, grid).map((r) => [r.id, r.area]));

  it("folds two lines stacked under the run of show, top first", () => {
    const regions = [show("show", at(1, 1, 6, 8)), line("l1", at(1, 9, 6, 1)), line("l2", at(1, 10, 6, 6))]; // prettier-ignore
    expect(fold(regions)).toEqual({ show: at(1, 1, 6, 15) });
    expect(fold([...regions].reverse())).toEqual({ show: at(1, 1, 6, 15) });
  });

  it("folds two lines stacked over the run of show, not only the nearest (#1159)", () => {
    const regions = [line("l1", at(1, 1, 6, 1)), line("l2", at(1, 2, 6, 1)), show("show", at(1, 3, 6, 14))]; // prettier-ignore
    expect(fold(regions)).toEqual({ show: at(1, 1, 6, 16) });
    expect(fold([...regions].reverse())).toEqual({ show: at(1, 1, 6, 16) });
  });

  it("folds a line between two runs of show into the one above it", () => {
    const regions = [show("top", at(1, 1, 6, 7)), line("l1", at(1, 8, 6, 1)), show("foot", at(1, 9, 6, 7))]; // prettier-ignore
    const want = { top: at(1, 1, 6, 8), foot: at(1, 9, 6, 7) };
    expect(fold(regions)).toEqual(want);
    expect(fold([...regions].reverse())).toEqual(want);
  });
});
