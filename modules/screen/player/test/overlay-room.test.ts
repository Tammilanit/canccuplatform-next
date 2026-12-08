/**
 * An overlay claim takes its own room (#983): while it shows, the bar fills the grid's last row,
 * the boxes that reach into that row end above it, and what lies wholly in it (the ticker) waits
 * under the bar, so the bar covers no box's content. The Pulse's and Portrait's regions as the
 * built-ins place them (src/compose/layouts.ts).
 */
import { describe, expect, it } from "vitest";
import { overlayRoom } from "../src/overlay-room.js";

const at = (column: number, row: number, columns: number, rows: number) => ({
  column,
  row,
  columns,
  rows,
});

const PULSE = [
  { id: "header", role: "header", area: at(1, 1, 12, 1) },
  { id: "hero", role: "hero", area: at(1, 2, 8, 10) },
  { id: "rail", role: "rail", area: at(9, 2, 4, 6) },
  { id: "venue_rail", role: "venue_rail", area: at(9, 8, 4, 4) },
  { id: "ticker", role: "ticker", area: at(1, 12, 12, 1) },
  { id: "_full", role: "full", area: at(1, 1, 12, 12) },
  { id: "_overlay", role: "overlay", area: at(1, 1, 12, 12) },
];

describe("an overlay claim's room", () => {
  it("puts the bar in the last row and hides the ticker under it", () => {
    const room = overlayRoom(PULSE, 12);
    if (room === null) throw new Error("no room");
    expect(room.areas.get("_overlay")).toEqual(at(1, 12, 12, 1));
    expect([...room.covered]).toEqual(["ticker"]);
  });

  it("leaves the boxes above the last row where they are", () => {
    const room = overlayRoom(PULSE, 12);
    if (room === null) throw new Error("no room");
    for (const id of ["header", "hero", "rail", "venue_rail"])
      expect(room.areas.get(id), id).toEqual(PULSE.find((r) => r.id === id)?.area);
  });

  it("ends a box that reaches into the last row above it, and a takeover too", () => {
    const regions = [
      { id: "tall", role: null, area: at(1, 3, 6, 14) },
      { id: "_full", role: "full", area: at(1, 1, 6, 16) },
      { id: "_overlay", role: "overlay", area: at(1, 1, 6, 16) },
    ];
    const room = overlayRoom(regions, 16);
    if (room === null) throw new Error("no room");
    expect(room.areas.get("tall")).toEqual(at(1, 3, 6, 13));
    expect(room.areas.get("_full")).toEqual(at(1, 1, 6, 15));
    expect(room.covered.size).toBe(0);
  });

  it("covers a one-row strip in the last row that is not the ticker (Hero's run of show)", () => {
    const regions = [
      { id: "hero", role: "hero", area: at(1, 2, 12, 10) },
      { id: "rail", role: "rail", area: at(1, 12, 12, 1) },
      { id: "_overlay", role: "overlay", area: at(1, 1, 12, 12) },
    ];
    const room = overlayRoom(regions, 12);
    if (room === null) throw new Error("no room");
    expect([...room.covered]).toEqual(["rail"]);
    expect(room.areas.get("hero")).toEqual(at(1, 2, 12, 10));
  });

  // A coarse grid's last row is taller than the band: the bar keeps the old drawing, at the foot
  // over the boxes, and no box is hidden.
  it("takes no row on a one-row grid: no box hidden, no screen-high bar", () => {
    const regions = [
      { id: "left", role: "hero", area: at(1, 1, 1, 1) },
      { id: "right", role: "rail", area: at(2, 1, 1, 1) },
      { id: "_overlay", role: "overlay", area: at(1, 1, 2, 1) },
    ];
    expect(overlayRoom(regions, 1)).toBeNull();
  });

  it("takes no row on a 3-row grid, whose bottom box starts in the last row", () => {
    const regions = [
      { id: "top", role: "hero", area: at(1, 1, 4, 2) },
      { id: "bottom", role: "rail", area: at(1, 3, 4, 1) },
      { id: "_overlay", role: "overlay", area: at(1, 1, 4, 3) },
    ];
    expect(overlayRoom(regions, 3)).toBeNull();
  });
});
