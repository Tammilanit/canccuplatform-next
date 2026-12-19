// @vitest-environment happy-dom
// The idle rotation's hero items as the player draws them (#787 D1, sheet 01): the coming hours
// on a moving line, and the food item with its QR and a live countdown.
import { describe, expect, it } from "vitest";
import { DEFAULT_TEMPLATES } from "../src/templates.js";
import { renderTree } from "../src/tree.js";
import { fillCountdowns } from "../src/widget.js";

const draw = (type: string, view: Record<string, unknown>): HTMLElement => {
  const box = document.createElement("div");
  const nodes = DEFAULT_TEMPLATES[type] ?? [];
  box.append(...renderTree(nodes, { qr: null, stale: false, empty: false, ...view }));
  return box;
};

describe("the coming hours", () => {
  const view = {
    title: "The coming hours",
    subtitle: "Tonight from now to midnight",
    from: "2026-03-14T18:00:00.000Z",
    to: "2026-03-15T00:00:00.000Z",
    hours: 6,
    span_seconds: 21600,
    ticks: ["18:00", "19:00", "20:00", "21:00", "22:00", "23:00", "00:00"].map((text) => ({ text })),
    items: [
      { name: "Dinner", kind: "food", range_text: "18:00–19:30", place: "Café", col: 1, cols: 9, row: 1, label_col: 1, label_cols: 14, align: "start" },
      { name: "Finals", kind: "tournament", range_text: "22:15–00:00", place: "Main stage", col: 34, cols: 3, row: 2, label_col: 31, label_cols: 6, align: "end" },
    ],
    marks: [{ label: "Pizza order closes", at_text: "18:30", col: 4, align: "start" }],
  }; // prettier-ignore

  it("draws each item as a block in its lane, by its start and length, with its time range", () => {
    const box = draw("agenda_timeline", view);
    expect(box.querySelector(".lanstage-widget__title")?.textContent).toBe("The coming hours");
    expect(box.querySelector(".lanstage-widget__subtitle")?.textContent).toBe(
      "Tonight from now to midnight",
    );
    expect(box.querySelector(".lanstage-widget__track")?.className).toContain(
      "lanstage-widget__track--h6",
    );
    const spans = [...box.querySelectorAll(".lanstage-widget__lanes .lanstage-widget__span")];
    expect(spans.map((s) => s.querySelector(".lanstage-widget__name")?.textContent)).toEqual([
      "Dinner",
      "Finals",
    ]);
    // The label takes the room the server gave it; the box beside it, the item's own columns.
    expect(spans[1]?.className.split(" ")).toEqual(
      expect.arrayContaining([
        "lanstage-widget__col-31",
        "lanstage-widget__cols-6",
        "lanstage-widget__lane-2",
        "lanstage-widget__span--end",
        "lanstage-widget__span--tournament",
      ]),
    );
    const boxes = [...box.querySelectorAll(".lanstage-widget__lanes .lanstage-widget__block")];
    expect(boxes[1]?.className.split(" ")).toEqual(
      expect.arrayContaining([
        "lanstage-widget__col-34",
        "lanstage-widget__cols-3",
        "lanstage-widget__lane-2",
      ]),
    );
    expect(spans[1]?.querySelector(".lanstage-widget__range")?.textContent).toBe("22:15–00:00");
  });

  it("draws the hour axis, and the food mark small on it, apart from the lanes", () => {
    const box = draw("agenda_timeline", view);
    const ticks = [...box.querySelectorAll(".lanstage-widget__axis .lanstage-widget__tick")];
    expect(ticks.map((t) => t.textContent)).toEqual(view.ticks.map((t) => t.text));
    const mark = box.querySelector(".lanstage-widget__marks .lanstage-widget__mark");
    expect(mark?.className).toContain("lanstage-widget__col-4");
    expect(mark?.textContent).toBe("Pizza order closes18:30");
    expect(mark?.closest(".lanstage-widget__lanes")).toBeNull();
  });

  it("moves its now line and pill with the clock, across the whole line", () => {
    const box = draw("agenda_timeline", view);
    const now = box.querySelector<HTMLElement>(".lanstage-widget__now");
    fillCountdowns(box, Date.parse("2026-03-14T21:00:00Z"));
    expect(now?.style.getPropertyValue("--lanstage-progress")).toBe("0.5");
    expect(now?.querySelector(".lanstage-widget__now-pill")?.textContent).toBe("now");
  });
});

describe("the food item in the hero", () => {
  it("draws the order's QR and counts down to its close", () => {
    const box = draw("food_status", {
      title: "Food",
      big_label: "Open · closes",
      big_text: "18:30",
      orders: [{ pizzeria_name: "Demo Pizzeria", status_text: "Open · closes 18:30 · 9 pizzas" }],
      join: { url: "https://demo.example/pizza/orders/po_1", label: "Join the order", image_url: "data:image/svg+xml;base64,AA==" },
      countdown_at: "2026-03-14T18:30:00Z",
    }); // prettier-ignore
    const join = box.querySelector(".lanstage-widget__join");
    expect(join?.querySelector("img")?.getAttribute("src")).toBe("data:image/svg+xml;base64,AA==");
    expect(join?.textContent).toBe("Join the order");
    fillCountdowns(box, Date.parse("2026-03-14T18:18:00Z"));
    expect(box.querySelector(".lanstage-widget__countdown")?.textContent).toBe("00:12:00");
  });

  // #982: two big times stood unlabelled, and the row said the lead's words again.
  it("labels each time and draws the row's detail beside its status", () => {
    const box = draw("food_status", {
      title: "Food",
      big_label: "Order closes at",
      big_text: "18:30",
      countdown_label: "Closes in",
      countdown_at: "2026-03-14T18:30:00Z",
      orders: [{ pizzeria_name: "Demo Pizzeria", status_text: "Open · closes 18:30 · 9 pizzas", detail_text: "9 pizzas" }],
    }); // prettier-ignore
    expect(box.querySelector(".lanstage-widget__lead")?.textContent).toBe("Order closes at18:30");
    const clock = box.querySelector(".lanstage-widget__clock");
    expect(clock?.querySelector(".lanstage-widget__clock-label")?.textContent).toBe("Closes in");
    expect(clock?.querySelector("time.lanstage-widget__countdown")).not.toBeNull();
    const row = box.querySelector(".lanstage-widget__row");
    expect(row?.querySelector(".lanstage-widget__meta")?.textContent).toBe(
      "Open · closes 18:30 · 9 pizzas",
    );
    expect(row?.querySelector(".lanstage-widget__detail")?.textContent).toBe("9 pizzas");
  });

  it("draws no detail where the lead says it all", () => {
    const box = draw("food_status", {
      title: "Food",
      orders: [{ pizzeria_name: "Demo Pizzeria", status_text: "On the way · about 19:31", detail_text: null }],
    }); // prettier-ignore
    expect(box.querySelector(".lanstage-widget__detail")).toBeNull();
  });

  it("draws neither while no order is open to join or counting down", () => {
    const box = draw("food_status", { title: "Food", orders: [], join: null, countdown_at: null });
    expect(box.querySelector(".lanstage-widget__join")).toBeNull();
    expect(box.querySelector(".lanstage-widget__countdown")).toBeNull();
    expect(box.querySelector(".lanstage-widget__clock")).toBeNull();
  });
});
