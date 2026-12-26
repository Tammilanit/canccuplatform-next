// @vitest-environment happy-dom
// The run of show (#1088; contracts/screen.md, `agenda_now`; frames 10a and 10b): one box with two
// pages, "Next" for 12 s and "Hours" (the coming hours' line) for 10 s, on the zone's clock, so
// every screen of a zone turns together. A box too small for the line keeps Next. A roomy box
// draws the day after the next item's card, the view's `later`, as `day` (frames r3-10a, 10b).
import { describe, expect, it } from "vitest";
import type { Layout, Region, ScreenState } from "../src/state.js";
import { DEFAULT_TEMPLATES } from "../src/templates.js";
import { hoursPage, nextOnly, withStateText } from "../src/run-of-show.js";
import { renderTree } from "../src/tree.js";
import { turnShown } from "../src/turns.js";
import { setLanguage } from "../src/words.js";
import { screenState } from "./fake.js";

const HOURS = { title: "Run of show", items: [], page: "Hours", pages: [] };
const NEXT = { heading: "Run of show", items: [], page: "Next", pages: [], hours: HOURS };

const rail = (rows: number, view: Record<string, unknown> = NEXT): Region => ({
  id: "rail",
  role: "rail",
  area: { column: 9, row: 2, columns: 4, rows },
  layer: 0,
  rotation: "sequence",
  order: [0],
  cycle_started_at: "2026-03-14T18:00:00Z",
  idle: "logo",
  idle_view: null,
  widgets: [{ widget: "agenda_now", template: null, dwell_seconds: 40, view }],
  claim: null,
});

const state = (r: Region): ScreenState =>
  screenState({
    layout: { id: "pulse", aspect: "16:9", grid: { columns: 12, rows: 12 } },
    regions: [r],
  });

const typeAt = (r: Region, ms: number) => turnShown(r, 0, state(r), ms)?.type;

describe("the run of show", () => {
  it("shows Next for 12 s, then Hours for 10 s, on the zone's clock", () => {
    const r = rail(6);
    expect(typeAt(r, 0)).toBe("agenda_now");
    expect(typeAt(r, 11_999)).toBe("agenda_now");
    expect(typeAt(r, 12_000)).toBe("agenda_timeline");
    expect(typeAt(r, 21_999)).toBe("agenda_timeline");
    expect(typeAt(r, 22_000)).toBe("agenda_now");
    expect(typeAt(r, 22_000 * 50 + 12_500)).toBe("agenda_timeline");
  });

  it("draws Hours with the line's own view, a new key so the box fades between pages", () => {
    const r = rail(6);
    const next = turnShown(r, 0, state(r), 0);
    const hours = turnShown(r, 0, state(r), 12_000);
    expect(hours?.view.title).toBe("Run of show");
    expect(hours?.view.page).toBe("Hours");
    expect(hours?.key).not.toBe(next?.key);
  });

  it("keeps Next in a box smaller than the line's floor, and without a line", () => {
    expect(typeAt(rail(1), 12_000)).toBe("agenda_now");
    expect(typeAt(rail(6, { ...NEXT, hours: null }), 12_000)).toBe("agenda_now");
  });
});

describe("the run of show's footer", () => {
  const draw = (type: string, view: Record<string, unknown>): HTMLElement => {
    const box = document.createElement("div");
    box.append(...renderTree(DEFAULT_TEMPLATES[type] ?? [], { qr: null, stale: false, empty: false, ...view })); // prettier-ignore
    return box;
  };
  const row = { state: "next", name: "Semi-finals", starts_text: "19:30" };

  it("names the page that shows and draws a dot a page, the shown one on, on both pages", () => {
    const pages = (on: number) => [0, 1].map((i) => ({ state: i === on ? "on" : "off" }));
    for (const [type, view, label] of [
      ["agenda_now", { ...NEXT, items: [row], pages: pages(0) }, "Next"],
      ["agenda_timeline", { ...HOURS, pages: pages(1) }, "Hours"],
    ] as const) {
      const box = draw(type, view);
      expect(box.querySelector(".lanstage-widget__page-label")?.textContent, type).toBe(label);
      const dots = [...box.querySelectorAll(".lanstage-widget__dot")].map((d) => d.className);
      expect(dots.map((d) => d.includes("--on")), type).toEqual(label === "Next" ? [true, false] : [false, true]); // prettier-ignore
    }
  });

  it("draws no footer for the one-page box", () => {
    const box = draw("agenda_now", { items: [row] });
    expect(box.querySelector(".lanstage-widget__pages")).toBeNull();
  });
});

// A box too small for the Hours page draws Next alone, as the box did before the run of show: no
// footer of pages it never turns to, and its own heading. In the Hero layout's rail and on
// Ambient the footer and heading took the room of the one row the box holds, and cut it.
describe("the run of show in a box too small for Hours", () => {
  const layout = { id: "pulse", aspect: "16:9", grid: { columns: 12, rows: 12 } } as Layout;
  const box = (columns: number, rows: number) =>
    ({ id: "rail", area: { column: 1, row: 1, columns, rows } }) as unknown as Region;
  const item = (state: string) => ({ id: `it_${state}`, name: "Dinner", state });
  const paged = (state: string) => ({
    ...NEXT,
    items: [item(state)],
    pages: [{ state: "on" }, { state: "off" }],
  });

  it("keeps both pages, the footer and the heading in a box roomy enough for Hours", () => {
    const later = [item("later")];
    expect(nextOnly(box(4, 4), { ...paged("next"), later }, layout)).toEqual({ ...paged("next"), later, day: later }); // prettier-ignore
    expect(nextOnly(box(4, 4), paged("next"), layout)).toEqual(paged("next"));
    expect(hoursPage(box(4, 4), paged("next"), layout, 12_000)).not.toBeNull();
  });

  it("hands a box too small for Hours no day, and a view with no Hours page none", () => {
    const later = [item("later")];
    const next = nextOnly(box(3, 12), { ...paged("next"), later }, layout);
    expect(next).not.toHaveProperty("day");
    const plain = { items: [item("next")], later };
    expect(nextOnly(box(4, 4), plain, layout)).toBe(plain);
  });

  it("shows the Hours page only in a roomy box, in the second part of the turn", () => {
    expect(hoursPage(box(4, 4), paged("next"), layout, 5_000)).toBeNull();
    expect(hoursPage(box(4, 4), paged("next"), layout, 15_000)).toBe(HOURS);
    expect(hoursPage(box(3, 12), paged("next"), layout, 15_000)).toBeNull();
  });

  it("draws Next alone in a smaller box: no footer, and the heading it had before", () => {
    const small = box(3, 12);
    expect(hoursPage(small, paged("next"), layout, 12_000)).toBeNull();
    const next = nextOnly(small, paged("next"), layout);
    expect(next).not.toHaveProperty("pages");
    expect(next).not.toHaveProperty("page");
    expect(next).not.toHaveProperty("hours");
    expect(next.heading).toBe("Coming next");
    // A now row labels the rows itself (#918): no heading then.
    expect(nextOnly(small, paged("now"), layout)).not.toHaveProperty("heading");
    // As the box draws it.
    expect(turnShown(rail(1, paged("next")), 0, state(rail(1)), 0)?.view).not.toHaveProperty(
      "pages",
    );
  });

  it("says its heading in the event's language (#1606)", () => {
    setLanguage("fi");
    try {
      expect(nextOnly(box(3, 12), paged("next"), layout).heading).toBe("Tulossa");
    } finally {
      setLanguage("en");
    }
  });

  it("leaves a view with no Hours page as compose sent it", () => {
    const plain = {
      title: "Now and next",
      heading: "Coming next",
      items: [item("next")],
      later: [],
    };
    expect(nextOnly(box(3, 12), plain, layout)).toBe(plain);
  });
});

// The lead's plan-vs-build check (frames r2-10c, 01c): the items past midnight ran on with no day;
// the frames head the first of them with its weekday.
describe("the run of show across midnight", () => {
  const row = (name: string, at: string) => ({ name, state: "next", starts_text: at.slice(11, 16), starts_at: at }); // prettier-ignore
  const later = [
    row("Pizza order 2 ready", "2026-03-14T23:30:00Z"),
    row("Quiet hours begin", "2026-03-15T00:30:00Z"),
    row("Breakfast", "2026-03-15T10:00:00Z"),
  ];
  const now = Date.parse("2026-03-14T22:38:00Z");
  const LAYOUT = { id: "pulse", aspect: "16:9", grid: { columns: 12, rows: 12 } } as Layout;

  it("heads the first item of a new day with its weekday, and only that one", () => {
    const view = nextOnly(rail(10), { ...NEXT, later }, LAYOUT, now, "UTC");
    const day = view.day as { name: string; day_heading?: string }[];
    expect(day.map((r) => r.day_heading ?? null)).toEqual([null, "Sunday", null]);
  });

  it("says the heading and the weekday in the event's language (#1606)", () => {
    setLanguage("fi");
    try {
      const view = nextOnly(rail(10), { ...NEXT, later }, LAYOUT, now, "UTC");
      const day = view.day as { day_heading?: string }[];
      expect(day.map((r) => r.day_heading ?? null)).toEqual([null, "sunnuntai", null]);
    } finally {
      setLanguage("en");
    }
  });

  // The review of #1088: the day started from today's date, so a card already past midnight left
  // its own day's rows under it headed as if the day began after the card.
  it("starts the day from the card's date, not today's", () => {
    const card = row("Night owls' quiz", "2026-03-15T00:10:00Z");
    const view = nextOnly(rail(10), { ...NEXT, items: [card], later: later.slice(1) }, LAYOUT, now, "UTC"); // prettier-ignore
    const day = view.day as { day_heading?: string }[];
    expect(day.map((r) => r.day_heading ?? null)).toEqual([null, null]);
  });

  it("reads the day in the zone's time zone", () => {
    const view = nextOnly(rail(10), { ...NEXT, later }, LAYOUT, now, "Pacific/Auckland");
    // 22:38 UTC is already the 15th in Auckland, and so is every item until its own midnight.
    const day = view.day as { day_heading?: string }[];
    expect(day.map((r) => r.day_heading ?? null)).toEqual([null, null, null]);
  });

  it("draws the weekday in the row the day starts with", () => {
    const view = nextOnly(rail(10), { ...NEXT, later }, LAYOUT, now, "UTC");
    const root = document.createElement("div");
    root.append(...renderTree(DEFAULT_TEMPLATES.agenda_now ?? [], view));
    const rows = [...root.querySelectorAll(".lanstage-widget__row")];
    expect(rows.map((r) => r.querySelector(".lanstage-widget__day")?.textContent ?? null)).toEqual([null, "Sunday", null]); // prettier-ignore
  });
});

describe("a row's label", () => {
  it("is the state in the screen's language where the view has none, as a handed state's rows", () => {
    setLanguage("fi");
    const view = { items: [{ state: "now" }, { state: "delayed", state_text: "Delayed" }], later: [{ state: "next" }, { state: "postponed" }] }; // prettier-ignore
    expect(withStateText(view)).toEqual({
      items: [
        { state: "now", state_text: "Nyt" },
        { state: "delayed", state_text: "Delayed" },
      ],
      later: [{ state: "next", state_text: "Seuraavaksi" }, { state: "postponed" }],
    });
    setLanguage("en");
    expect(withStateText({ items: [{ state: "next" }] })).toEqual({ items: [{ state: "next", state_text: "Next" }] }); // prettier-ignore
  });
});
