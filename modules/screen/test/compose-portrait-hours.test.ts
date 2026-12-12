/**
 * The coming hours on Portrait (#1088): the rail's run of show is 3 rows of 16, under the
 * player's floor for its Hours page (a third of the grid each way, run-of-show.ts), so the line
 * is not folded away with it: some box plays `agenda_timeline`.
 */
import { describe, expect, it } from "vitest";
import { buildRegions } from "../src/compose/build.js";
import type { RegionView } from "../src/compose/build.js";
import { poolShares } from "../src/compose/pool-share.js";
import { foldedLine } from "../src/compose/waiting.js";
import { liveFacts } from "./pool-facts.js";

const played = (r: RegionView) => new Set(r.order.map((i) => r.widgets[i]?.widget ?? ""));

describe("the coming hours on Portrait", () => {
  it("are played by some box when the run of show is too small for its Hours page", () => {
    const regions = buildRegions({
      zone: { key: "main", layoutId: "pulse_portrait", regions: {} },
      windowLayoutId: null,
      themeLayouts: [],
      portrait: true,
      facts: liveFacts(["countdown", "agenda_now", "agenda_timeline", "stats"]),
    }).regions.filter((r) => !r.id.startsWith("_"));
    expect(regions.some((r) => played(r).has("agenda_timeline"))).toBe(true);
  });

  const box = (rows: number) => ({
    id: "rail",
    hero: false,
    area: { column: 1, row: 1, columns: 6, rows },
    home: ["agenda_now"],
    live: ["agenda_now", "agenda_timeline"].map((type) => ({ type, kind: type })),
  });
  const grid = { columns: 6, rows: 16 };

  it("fold into a run of show only when it passes the player's floor", () => {
    expect([...(poolShares([box(3)], grid).get("rail") ?? [])].sort()).toEqual([
      "agenda_now",
      "agenda_timeline",
    ]);
    expect([...(poolShares([box(6)], grid).get("rail") ?? [])]).toEqual(["agenda_now"]);
  });

  it("are not folded into a run of show too small for them", () => {
    const show = { id: "show", area: { column: 1, row: 1, columns: 6, rows: 3 }, widgets: [] };
    const line = { id: "line", area: { column: 1, row: 4, columns: 6, rows: 2 }, widgets: [] };
    const widgetsOf = (r: { id: string }) => [
      { widget: r.id === "show" ? "agenda_now" : "agenda_timeline" } as never,
    ];
    expect(foldedLine([show, line], widgetsOf, grid)).toHaveLength(2);
    expect(foldedLine([show, line], widgetsOf, { columns: 6, rows: 9 })).toHaveLength(1);
  });
});
