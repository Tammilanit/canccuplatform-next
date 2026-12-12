/**
 * The fit cascade's planner (#1088, docs/plans/issue-1088.md, Task 1; the lead's frame
 * `r2-01-rules-b-fit-cascade`): grow → scale to the floor → condense → pages → "+N more". Pure
 * numbers, so no DOM: a box of the lobby's "Still missing" size at 1920 × 1080 (u = 9.84 px), rows
 * 1.2 lines high, an avatar as wide as its row while the type is at the band step or larger.
 */
import { describe, expect, it } from "vitest";
import { moreCount, pageAt, planCascade } from "../src/fit-cascade.js";
import type { Measure, Profile } from "../src/fit-cascade.js";

const U = 9.84;
const row = (step: number): number => step * U * 1.2;

/** A list box: `ems` are the names' widths in em, one per item. */
function measure(height: number, ems: readonly number[]): Measure {
  return {
    width: 744,
    height,
    u: U,
    ems,
    gap: 30,
    row: (step) => row(step),
    lead: (step, lean) => (lean ? 0 : row(step)),
    more: (step) => row(step),
  };
}

/** A list that may take columns and pages: the lobby's, Voice rooms', a leaderboard's. */
const LIST: Profile = {
  steps: [8, 5.5, 4.4, 4, 3.4],
  base: 4,
  leanBelow: 4.4,
  columns: true,
  pages: true,
};
/** Playing now: banner rows of at least 92 px, no columns, no pages (r2-10c, r2-10d). */
const PLAYING: Profile = {
  steps: [5.5, 4.4, 4],
  base: 4,
  leanBelow: 4.4,
  columns: false,
  pages: false,
};

/** `n` names of about 12 characters (6.5 em at the bold sans). */
const names = (n: number): number[] => Array.from({ length: n }, () => 6.5);

describe("planCascade", () => {
  it("5 names grow: a larger step, with avatars", () => {
    const plan = planCascade(measure(490, names(5)), LIST);
    expect(plan.stage).toBe("grow");
    expect(plan.step).toBeGreaterThan(4);
    expect(plan.lean).toBe(false);
    expect(plan.columns).toBe(1);
  });

  it("12 names scale to the floor in one column", () => {
    const plan = planCascade(measure(490, names(12)), LIST);
    expect(plan).toMatchObject({ stage: "scale", step: 3.4, columns: 1, pages: 1, more: 0 });
  });

  it("24 names condense into columns, avatars dropped", () => {
    const plan = planCascade(measure(490, names(24)), LIST);
    expect(plan).toMatchObject({ stage: "condense", step: 3.4, lean: true, columns: 2, pages: 1 });
  });

  it("60 names page at the floor, at the widest column count the names allow", () => {
    const plan = planCascade(measure(490, names(60)), LIST);
    expect(plan).toMatchObject({ stage: "pages", step: 3.4, lean: true, columns: 3, perPage: 36 });
    expect(plan.pages).toBe(2);
    expect(plan.more).toBe(0);
  });

  it("90 names end in +12 more on the third page (r2-03d: 3 columns, 27 a page)", () => {
    const plan = planCascade(measure(380, names(90)), LIST);
    expect(plan).toMatchObject({ stage: "more", columns: 3, perPage: 27, pages: 3, more: 12 });
  });

  it("names too wide for a column hold the columns back: pages of one column", () => {
    const ems = Array.from({ length: 20 }, (_, i) => (i % 5 === 0 ? 6.5 : 30));
    const plan = planCascade(measure(490, ems), LIST);
    expect(plan).toMatchObject({ stage: "pages", columns: 1, perPage: 12, pages: 2 });
  });

  // The lead's plan-vs-build check: 60 short names and a few long ones took four columns, and the
  // long ones ended in "…". A column is allowed only while every name still fits whole.
  it("one name that would not fit a column whole holds the columns back, however short the rest", () => {
    const ems = Array.from({ length: 60 }, (_, i) => (i === 7 ? 4.5 : 2.5));
    const plan = planCascade(measure(490, ems), LIST);
    expect(plan).toMatchObject({ stage: "pages", columns: 4, perPage: 48, pages: 2 });
    const short = planCascade(
      measure(
        490,
        Array.from({ length: 60 }, () => 2.5),
      ),
      LIST,
    );
    expect(short).toMatchObject({ stage: "condense", columns: 5 });
  });

  it("one nick far longer than the rest ends in … and holds no columns back", () => {
    for (const nick of [30, 14]) {
      const plan = planCascade(measure(490, [nick, ...names(59)]), LIST);
      expect(plan).toMatchObject({ stage: "pages", columns: 3, perPage: 36, pages: 2 });
    }
  });

  it("a 32-character nick takes the list to the floor, where it may end in …", () => {
    const plan = planCascade(measure(490, [6.5, 6.5, 30]), LIST);
    expect(plan).toMatchObject({ stage: "scale", step: 3.4, columns: 1, more: 0 });
  });

  it("a list without pages goes straight to +N more (Playing now in the rail, r2-10d)", () => {
    const rail: Measure = { ...measure(320, names(8)), row: () => 92, more: () => 40 };
    const plan = planCascade(rail, PLAYING);
    expect(plan).toMatchObject({ stage: "more", columns: 1, pages: 1, more: 5 });
  });

  it("an empty list fits as it is", () => {
    expect(planCascade(measure(490, []), LIST)).toMatchObject({ stage: "grow", pages: 1, more: 0 });
  });
});

describe("moreCount", () => {
  it("counts what the pages leave out, the last page giving its bottom row to the line", () => {
    expect(moreCount(90, 27, 24, 3)).toBe(12);
    expect(moreCount(66, 22, 20, 3)).toBe(0);
    expect(moreCount(67, 22, 20, 3)).toBe(3);
    expect(moreCount(8, 3, 3, 1)).toBe(5);
  });
});

describe("pageAt", () => {
  it("is the same for one server time, on every screen of a zone", () => {
    expect(pageAt(1_000_000, 8000, 3)).toBe(pageAt(1_000_000, 8000, 3));
    expect(pageAt(0, 8000, 3)).toBe(0);
    expect(pageAt(8000, 8000, 3)).toBe(1);
    expect(pageAt(24_000, 8000, 3)).toBe(0);
  });

  it("fewer items clamp the page: one page is always page 0", () => {
    expect(pageAt(8000 * 7, 8000, 1)).toBe(0);
    expect(pageAt(8000 * 7, 8000, 0)).toBe(0);
  });
});

/** The lobby's "Still missing" (#1098, frame r2-03a): a short list grows in balanced columns. */
const PANEL: Profile = { ...LIST, growColumns: true };
/** `n` short nicks (4 em: "Kestrel", "Juno"). */
const nicks = (n: number): number[] => Array.from({ length: n }, () => 4);

describe("planCascade, a panel that grows in columns", () => {
  it("12 short nicks grow to a larger step in two columns of six", () => {
    const plan = planCascade(measure(490, nicks(12)), PANEL);
    expect(plan).toMatchObject({ stage: "grow", step: 5.5, columns: 2, perPage: 12, pages: 1 });
  });

  it("a list without the flag keeps one column at the floor", () => {
    expect(planCascade(measure(490, nicks(12)), LIST)).toMatchObject({ step: 3.4, columns: 1 });
  });

  it("the columns are checked as drawn: a step that overflows is passed over", () => {
    const drawn = { ...measure(490, nicks(12)), fitsColumns: (step: number) => step < 5.5 };
    expect(planCascade(drawn, PANEL)).toMatchObject({ step: 4.4, columns: 2, perPage: 12 });
  });

  it("never more than two columns while it grows", () => {
    expect(planCascade(measure(300, nicks(12)), PANEL).columns).not.toBe(3);
  });

  it("a name too wide for two columns keeps the panel in one", () => {
    const plan = planCascade(measure(490, [...nicks(5), 30]), PANEL);
    expect(plan.columns).toBe(1);
  });
});
