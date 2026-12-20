// The layout guard's expected failures (stack/guard-expected.mjs, #1007): an entry a full run no
// longer needs is named for removal, but only once every view it covers was judged (#1329 item 29).
import { describe, expect, it } from "vitest";
import { coveringOf, unneeded } from "./stack/guard-expected.mjs";
import type { Expected } from "./stack/guard-expected.mjs";

const HD: [number, number] = [1920, 1080];
const entry = (over: Partial<Expected> = {}): Expected => ({
  theme: "synthwave",
  check: "padding",
  view: /^dashboard-claim-overlay$/,
  issue: "#1",
  why: "a test",
  ...over,
});

describe("the guard's expected failures", () => {
  it("covers the views of its theme, view and size", () => {
    const e = entry({ size: [HD] });
    expect(coveringOf("synthwave", HD, "dashboard-claim-overlay", [e])).toEqual([e]);
    expect(coveringOf("default", HD, "dashboard-claim-overlay", [e])).toEqual([]);
    expect(coveringOf("synthwave", HD, "dashboard", [e])).toEqual([]);
    expect(coveringOf("synthwave", [1080, 1920], "dashboard-claim-overlay", [e])).toEqual([]);
  });

  it("names an entry no view hit for removal", () => {
    const e = entry();
    expect(unneeded(["synthwave"], new Set(), new Set(), [e])).toEqual([e]);
    expect(unneeded(["synthwave"], new Set([e]), new Set(), [e])).toEqual([]);
    expect(unneeded(["default"], new Set(), new Set(), [e])).toEqual([]);
    expect(unneeded(["synthwave"], new Set(), new Set(), [entry({ strict: false })])).toEqual([]);
  });

  // A page that never opened, or a view that threw, judged nothing: its entry may still be needed.
  it("never names an entry whose view was not judged", () => {
    const e = entry();
    expect(unneeded(["synthwave"], new Set(), new Set([e]), [e])).toEqual([]);
  });
});
