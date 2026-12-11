import { describe, expect, it } from "vitest";
import { hoursPage, nextOnly } from "../src/run-of-show.js";
import type { Layout, Region } from "../src/state.js";

// The run of show's box with both pages (#1088; frames r3-10a and 10b): the day after the next
// item's card is the view's `later`, drawn only where the Hours page is, a box a third of the
// screen each way.
const layout = { grid: { columns: 12, rows: 12 } } as unknown as Layout;
const region = (columns: number, rows: number) => ({ area: { column: 1, row: 1, columns, rows } }) as unknown as Region; // prettier-ignore
const later = [{ id: "a", name: "Warm-up", state: "next" }];
const paged = {
  items: [{ id: "n", name: "Last call", state: "next" }],
  later,
  hours: { items: [] },
};

describe("the run of show's pages", () => {
  it("hands a roomy box the day after the card, and keeps the page's parts", () => {
    const view = nextOnly(region(4, 5), paged, layout);
    expect(view.day).toEqual(later);
    expect(view.hours).toBe(paged.hours);
  });

  it("hands a box too small for the Hours page Next alone, with no day", () => {
    const view = nextOnly(region(3, 5), paged, layout);
    expect(view).not.toHaveProperty("day");
    expect(view).not.toHaveProperty("hours");
  });

  it("leaves a run of show with no coming hours as it was", () => {
    const plain = { items: paged.items, later };
    expect(nextOnly(region(4, 5), plain, layout)).toBe(plain);
  });

  it("shows the Hours page only in a roomy box, in the second part of the turn", () => {
    expect(hoursPage(region(4, 5), paged, layout, 5_000)).toBeNull();
    expect(hoursPage(region(4, 5), paged, layout, 15_000)).toBe(paged.hours);
    expect(hoursPage(region(3, 5), paged, layout, 15_000)).toBeNull();
  });
});
