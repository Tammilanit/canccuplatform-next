// @vitest-environment happy-dom
/**
 * One box heading (#1006): every widget's heading is the same element and class, a
 * `p.lanstage-widget__title`, so a theme that styles that one class styles every heading alike.
 * Before, "Playing now", "Top games" and "Coming next" were titles while the graph and Right now
 * were kickers, and Synthwave drew two fonts and two sizes. A kicker stays what the contract makes
 * it: the small line above an announcement's or a hero's headline, never a box's heading.
 */
import { describe, expect, it } from "vitest";
import { DEFAULT_TEMPLATES } from "../src/templates.js";
import { renderTree } from "../src/tree.js";

const draw = (type: string, view: Record<string, unknown>): HTMLElement => {
  const box = document.createElement("div");
  const nodes = DEFAULT_TEMPLATES[type] ?? [];
  box.append(...renderTree(nodes, { qr: null, stale: false, empty: false, ...view }));
  return box;
};

/** Each boxed widget with a view that draws its heading, and the heading's words. */
const BOXES: [string, Record<string, unknown>, string][] = [
  ["now_playing", { games: [{ name: "Demo Game", players: 3 }] }, "Playing now"],
  ["top_games", { window_hours: 96, games: [{ rank: 1, name: "Demo Game", hours: 4, level: 10 }] }, "Top games"], // prettier-ignore
  ["voice_rooms", { rooms: [{ name: "Lobby", member_count: 4 }] }, "Voice rooms"],
  ["agenda_now", { heading: "Coming next", items: [{ name: "Doors open", state: "next" }] }, "Coming next"], // prettier-ignore
  ["activity_graph", { label: "Online · whole event", meta: "peak 34 · Fri 22:00" }, "Online · whole event"], // prettier-ignore
  ["stats", { online: 8 }, "Right now"],
  ["today_numbers", { title: "Today in numbers", day_text: "Saturday" }, "Today in numbers"],
  ["agenda_timeline", { title: "Coming hours" }, "Coming hours"],
  ["food_status", { title: "Food", pizzeria_name: "Demo Pizzeria" }, "Food"],
  ["finalist_cards", { title: "Finalists" }, "Finalists"],
  // The evening's stories (#950): each box's heading is the one shared title too.
  ["player_spotlight", { title: "Spotlight" }, "Spotlight"],
  ["stat_highlight", { title: "Tonight's numbers" }, "Tonight's numbers"],
  ["rivalry", { title: "Rivalry" }, "Rivalry"],
  ["climber", { title: "Biggest climber" }, "Biggest climber"],
  ["session_recap", { title: "Recap" }, "Recap"],
  ["best_moments", { title: "Best moments" }, "Best moments"],
];

describe("a box's heading", () => {
  it.each(BOXES)("is one p.lanstage-widget__title in %s, and no kicker", (type, view, words) => {
    const box = draw(type, view);
    const titles = [...box.querySelectorAll(".lanstage-widget__title")];
    expect(titles.map((t) => [t.tagName, t.textContent])).toEqual([["P", words]]);
    expect(box.querySelector(".lanstage-widget__kicker")).toBeNull();
  });

  it("keeps the graph's peak beside its heading, in the one head", () => {
    const head = draw("activity_graph", {
      label: "Online · 24 h",
      meta: "peak 34 · 22:00",
    }).querySelector(".lanstage-widget__head");
    expect([...(head?.children ?? [])].map((c) => c.className)).toEqual([
      "lanstage-widget__title",
      "lanstage-widget__meta",
    ]);
  });
});
