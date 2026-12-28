/**
 * Where a window loses, its "loses to" label never prints over the window's own lines (#1699): a
 * stretch that starts under them is labelled at its top, one that starts beside them is labelled
 * below them while room is left, and one with no room left is drawn without a label.
 */
import { describe, expect, it } from "vitest";
import { lossLabel } from "../src/studio/schedule-view.js";

// 18:00–23:00, tall enough for both of its lines.
const block = { startMinute: 1080, endMinute: 1380 };

describe("a losing stretch's label", () => {
  it("sits at the top of a stretch that starts under the window's lines", () => {
    expect(lossLabel(block, { startMinute: 1155, endMinute: 1380 })).toEqual({
      labelled: true,
      pad: 0,
    });
  });

  it("moves below the window's lines when the stretch starts beside them", () => {
    // 18:15–19:15 starts 15 minutes in; the two lines reach 43 minutes down.
    expect(lossLabel(block, { startMinute: 1095, endMinute: 1155 })).toEqual({
      labelled: true,
      pad: 28,
    });
  });

  it("is left out when too little of the stretch is below the window's lines", () => {
    expect(lossLabel(block, { startMinute: 1095, endMinute: 1140 }).labelled).toBe(false);
  });

  it("counts one line on a window too short for its second", () => {
    const short = { startMinute: 1080, endMinute: 1139 };
    expect(lossLabel(short, { startMinute: 1090, endMinute: 1139 })).toEqual({
      labelled: true,
      pad: 14,
    });
  });

  it("is left out on a stretch shorter than a label, as before", () => {
    expect(lossLabel(block, { startMinute: 1200, endMinute: 1220 }).labelled).toBe(false);
  });
});
