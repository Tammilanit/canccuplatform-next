// @vitest-environment happy-dom
// The run of show (#1088; contracts/screen.md, `agenda_now`; frames 10a and 10b): one box with two
// pages, "Next" for 12 s and "Hours" (the coming hours' line) for 10 s, on the zone's clock, so
// every screen of a zone turns together. A box too small for the line keeps Next.
import { describe, expect, it } from "vitest";
import type { Region, ScreenState } from "../src/state.js";
import { DEFAULT_TEMPLATES } from "../src/templates.js";
import { renderTree } from "../src/tree.js";
import { turnShown } from "../src/turns.js";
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
      expect(box.querySelector(".canccu-widget__page-label")?.textContent, type).toBe(label);
      const dots = [...box.querySelectorAll(".canccu-widget__dot")].map((d) => d.className);
      expect(dots.map((d) => d.includes("--on")), type).toEqual(label === "Next" ? [true, false] : [false, true]); // prettier-ignore
    }
  });

  it("draws no footer for the one-page box", () => {
    const box = draw("agenda_now", { items: [row] });
    expect(box.querySelector(".canccu-widget__pages")).toBeNull();
  });
});
