/**
 * A living zone's shape over time (#1496, plan D1–D3): the wish must hold 2 minutes and the last
 * change be the minimum time old; the change lands at T; a stored row after a restart lands at
 * the same T; a takeover drops a change not yet begun; a photo pop takes over once per the time.
 */
import { describe, expect, it } from "vitest";
import { WANT_MS, nextShape, photoTakeover } from "../src/compose/shape-step.js";
import type { ChangePlan, ShapeRow } from "../src/compose/shape-step.js";

const T0 = Date.parse("2026-03-14T18:00:00Z");
const MIN = 10 * 60_000;
const plan: ChangePlan = () => ({ at: { landscape: T0 + 13 * 60_000, portrait: T0 + 13 * 60_000 + 5000 }, holds: { landscape: { voice: { widget: "voice_rooms", template: null, embed: null, view: "v", nth: 0 } }, portrait: {} } }); // prettier-ignore
const row = (o: Partial<ShapeRow> = {}): ShapeRow => ({ shape: "big", since: T0 - MIN, wanted: "big", wanted_since: T0 - MIN, photo_key: null, photo_at: null, pending: null, ...o }); // prettier-ignore

describe("the shape's step", () => {
  it("takes the wanted shape at once with no row", () => {
    const s = nextShape(null, "six", T0, plan, MIN);
    expect(s.draw).toEqual({ landscape: "six", portrait: "six" });
    expect(s.row).toMatchObject({ shape: "six", since: T0, pending: null });
  });

  it("changes nothing before 2 minutes of wanting, and asks to be built again then", () => {
    const s = nextShape(row(), "six", T0, plan, MIN);
    expect(s.draw.landscape).toBe("big");
    expect(s.row).toMatchObject({ wanted: "six", wanted_since: T0, pending: null });
    expect(s.changeAt).toBe(T0 + WANT_MS);
    const later = nextShape(s.row, "six", T0 + WANT_MS - 1, plan, MIN);
    expect(later.row.pending).toBeNull();
  });

  it("waits for the minimum time since the last change (10 by default, 3 when set)", () => {
    const recent = row({ since: T0 - 60_000, wanted: "six", wanted_since: T0 - WANT_MS });
    expect(nextShape(recent, "six", T0, plan, MIN).row.pending).toBeNull();
    expect(nextShape(recent, "six", T0, plan, MIN).changeAt).toBe(T0 - 60_000 + MIN);
    expect(nextShape(recent, "six", T0 + 2 * 60_000, plan, 3 * 60_000).row.pending).not.toBeNull();
  });

  it("once due, lands at T per orientation, holding the leaving boxes until then", () => {
    const due = nextShape(row({ wanted: "six", wanted_since: T0 - WANT_MS }), "six", T0, plan, MIN);
    expect(due.row.pending).toMatchObject({ shape: "six", due_at: T0, holds: { landscape: { voice: { widget: "voice_rooms", template: null, embed: null, view: "v", nth: 0 } } } }); // prettier-ignore
    expect(due.draw.landscape).toBe("big");
    expect(due.changeAt).toBe(T0 + 13 * 60_000);
    const landscapeAt = nextShape(due.row, "six", T0 + 13 * 60_000, plan, MIN);
    expect(landscapeAt.draw).toEqual({ landscape: "six", portrait: "big" });
    const both = nextShape(landscapeAt.row, "six", T0 + 13 * 60_000 + 5000, plan, MIN);
    expect(both.row).toMatchObject({ shape: "six", since: T0 + 13 * 60_000, pending: null });
  });

  it("lands a stored pending change at the same T after a restart", () => {
    const due = nextShape(row({ wanted: "six", wanted_since: T0 - WANT_MS }), "six", T0, plan, MIN);
    const stored = JSON.parse(JSON.stringify(due.row)) as ShapeRow;
    const other: ChangePlan = () => ({ at: { landscape: T0 + 99e6, portrait: T0 + 99e6 }, holds: { landscape: {}, portrait: {} } }); // prettier-ignore
    expect(nextShape(stored, "six", T0 + 60_000, other, MIN).row.pending?.at.landscape).toBe(T0 + 13 * 60_000); // prettier-ignore
    // No second change within the minimum time of the landed one.
    const landed = nextShape(stored, "six", T0 + 14 * 60_000, other, MIN).row;
    expect(nextShape(landed, "busy", T0 + 17 * 60_000, other, MIN).row.pending).toBeNull();
  });

  it("drops a change not yet begun when the wish goes or a takeover plays", () => {
    const due = nextShape(row({ wanted: "six", wanted_since: T0 - WANT_MS }), "six", T0, plan, MIN);
    expect(nextShape(due.row, "big", T0 + 1000, plan, MIN).row.pending).toBeNull();
    expect(nextShape(due.row, "six", T0 + 1000, plan, MIN, true).row.pending).toBeNull();
    expect(nextShape(row({ wanted: "six", wanted_since: T0 - WANT_MS }), "six", T0, plan, MIN, true).row.pending).toBeNull(); // prettier-ignore
  });

  it("asks for no rebuild while a takeover plays: its end rebuilds the zone", () => {
    const waits = row({ wanted: "six", wanted_since: T0 - WANT_MS });
    expect(nextShape(waits, "six", T0, plan, MIN, true).changeAt).toBeNull();
    expect(nextShape(row(), "six", T0, plan, MIN, true).changeAt).toBeNull();
  });
});

describe("a photo pop's takeover", () => {
  it("takes over at most once per the minimum time, and keeps it while it plays", () => {
    const first = photoTakeover(row(), "p1", T0, MIN);
    expect(first).toMatchObject({ allowed: true, row: { photo_key: "p1", photo_at: T0 } });
    expect(photoTakeover(first.row, "p1", T0 + 40_000, MIN).allowed).toBe(true);
    expect(photoTakeover(first.row, "p2", T0 + 5 * 60_000, MIN)).toMatchObject({ allowed: false, row: first.row }); // prettier-ignore
    expect(photoTakeover(first.row, "p2", T0 + MIN, MIN).allowed).toBe(true);
  });
});
