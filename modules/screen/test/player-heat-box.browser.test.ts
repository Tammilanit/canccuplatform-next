/// <reference lib="dom" />
/**
 * The activity graph's hour by day (graph-heat.css) in Chromium: its weekday column is as wide as
 * its widest name, so "Wed" never runs into its first hour, and every row's hours line up; and its
 * heading is never cut by a fraction of a pixel the heads' fit took for room (#1585).
 */
import { afterAll, describe, expect, it } from "vitest";
import type { Page } from "playwright-core";
import { WIDE_FONT, entry, inBox, start, stop } from "./box-fill-kit.js";

const browser = await start();
afterAll(stop);

const cells = (peak: number) =>
  Array.from({ length: 24 }, (_, h) => ({ level: h % 11, state: h === peak ? "peak" : "past" }));
const HEAT = entry("activity_graph", {
  metric: "games",
  type: "hour_by_day",
  label: "Games · hour by day",
  meta: "busiest Wed 21:00",
  scale: [],
  points: [],
  days: [
    { day_text: "Mon", cells: cells(-1) },
    { day_text: "Wed", cells: cells(21) },
    { day_text: "Fri", cells: cells(-1) },
  ],
  qr: null,
  stale: false,
  empty: false,
});

/** The press-start face for the body too: a whole em a letter, the widest a theme draws. */
const WIDE_BODY = WIDE_FONT.then((css) => `${css}:root{--lanstage-font-body:"t-wide"}`);

describe.skipIf(browser === undefined)("hour by day's weekdays", { timeout: 60_000 }, () => {
  for (const [name, css] of [
    ["the pinned face", Promise.resolve("")],
    ["the widest face", WIDE_BODY],
  ] as const)
    it(`each weekday ends before its first hour, the hours in line, in ${name}`, async () => {
      const got = await inBox("Dashboard box", { entry: HEAT }, (page) =>
        page.$$eval(".lanstage-region--right_now .lanstage-widget__day", (days) =>
          days.map((d) => {
            const label = d.querySelector(".lanstage-widget__day-name");
            const first = d.querySelector(".lanstage-widget__cell");
            if (label === null || first === null) throw new Error("no weekday or hour");
            const range = document.createRange();
            range.selectNodeContents(label);
            return {
              text: label.textContent,
              textRight: range.getBoundingClientRect().right,
              cellLeft: first.getBoundingClientRect().left,
            };
          }),
        ),
      await css); // prettier-ignore
      expect(got.map((d) => d.text)).toEqual(["Mon", "Wed", "Fri"]);
      for (const d of got) expect(d.textRight, d.text).toBeLessThanOrEqual(d.cellLeft);
      const lefts = got.map((d) => d.cellLeft);
      for (const left of lefts) expect(left).toBeCloseTo(lefts[0] ?? 0, 0);
    });
});

const TITLE = ".lanstage-region--right_now .lanstage-widget__title";

/** The heading's text as laid out (a range: an ellipsis is paint only) and its content box. */
const titleOf = (page: Page) =>
  page.$eval(TITLE, (t) => {
    const range = document.createRange();
    range.selectNodeContents(t);
    const cs = getComputedStyle(t);
    const box = t.getBoundingClientRect();
    const text = range.getBoundingClientRect();
    return {
      text: text.width,
      room: box.width - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight),
      right: text.right,
      roomRight: box.right - parseFloat(cs.paddingRight),
    };
  });

describe.skipIf(browser === undefined)("hour by day's heading", { timeout: 60_000 }, () => {
  it("a heading a fraction of a pixel too wide steps or wraps, never ends in an ellipsis", async () => {
    const natural = await inBox("Dashboard box", { entry: HEAT }, titleOf);
    // The same heading, its box 0.4 px narrower than its text: scrollWidth rounds it to one px.
    const css = `${TITLE}{max-width:${String(natural.text - 0.4)}px}`;
    const got = await inBox("Dashboard box", { entry: HEAT }, titleOf, css);
    expect(got.text).toBeLessThanOrEqual(got.room + 0.01);
  });

  it("a heading whose mark and gap take its room steps or wraps, never clipped", async () => {
    // Level Up's heading (its base.css): a flex row with a mark before the text, which the text's
    // own width leaves out. Its box as wide as its text: the mark and gap overflow it by about an em.
    const mark = `${TITLE}{display:flex;gap:0.55em}${TITLE}::before{content:"";flex:none;width:0.55em;height:0.55em}`; // prettier-ignore
    const natural = await inBox("Dashboard box", { entry: HEAT }, titleOf);
    const css = `${mark}${TITLE}{max-width:${String(natural.text + 2)}px}`;
    const got = await inBox("Dashboard box", { entry: HEAT }, titleOf, css);
    expect(got.right).toBeLessThanOrEqual(got.roomRight + 0.01);
  });
});
