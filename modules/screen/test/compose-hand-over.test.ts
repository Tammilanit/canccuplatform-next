// The hand-over by runs (#416, #984) and the run of show's column (#1088): a waiting box's cells
// go to the box beside it, above or below it, never over another box (#1121).
import { describe, expect, it } from "vitest";
import { handedOver } from "../src/compose/waiting.js";
import { areas, at, box, build, overlapping } from "./waiting-kit.js";

describe("the hand-over by runs", () => {
  it("gives a run to the box on its left, else on its right, else to the background", () => {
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
  // it takes the run on its left (the first run) and online takes voice: no cell left blank.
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
      box("b", at(4, 5, 3, 3)),
    ];
    // The top box took w1 on its right, so it no longer spans exactly w2's columns.
    const out = handedOver(regions, new Set(["w1", "w2"]), true);
    expect(overlapping(out)).toEqual([]);
    expect(Object.fromEntries(out.map((r) => [r.id, r.area]))).toEqual({
      top: at(1, 1, 6, 4),
      b: at(4, 5, 3, 3),
    });
  });

  it("returns the regions as they are when nothing waits", () => {
    const regions = [box("a", at(1, 1, 12, 12))];
    expect(handedOver(regions, new Set())).toBe(regions);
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
