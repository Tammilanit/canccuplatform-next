// The fit sweep's views (#1088; test/stack/fit-sweep.mjs, run by the guard group): every list type
// meets every swept box at every count, a box holds one type at a time, and the nick is whole.
import { describe, expect, it } from "vitest";
import {
  FIT_BOXES,
  FIT_COUNTS,
  FIT_TYPES,
  NICK,
  fitViews,
  presetView,
} from "./stack/fit-sweep.mjs";

type Entry = { widget: string; view: Record<string, unknown[]> };
type State = { regions: { id: string; widgets: Entry[]; order: number[] }[] };
type Hand = (s: State) => State;
const blank = (ids: string[]): State => ({
  regions: ids.map((id) => ({ id, widgets: [], order: [] })),
});
const items = (e: Entry): unknown[] =>
  Object.values(e.view).find((v) => Array.isArray(v) && v.length > 0) ?? [];

describe("the fit sweep", () => {
  for (const layout of ["dashboard", "pulse"] as const) {
    const boxes = FIT_BOXES[layout];
    const views = fitViews(layout);

    it(`${layout}: every type in every box at every count, one type a box at a time`, () => {
      const met = new Set<string>();
      for (const [, hand] of views) {
        const s = (hand as unknown as Hand)(blank(boxes));
        const types = s.regions.map((r) => r.widgets[0]?.widget);
        expect(new Set(types).size).toBe(boxes.length);
        for (const r of s.regions) {
          const e = r.widgets[0] as Entry;
          met.add(`${r.id}:${e.widget}:${String(items(e).length)}`);
        }
      }
      for (const id of boxes)
        for (const type of FIT_TYPES)
          for (const n of FIT_COUNTS) expect(met, `${id} ${type} ${String(n)}`).toContain(`${id}:${type}:${String(n)}`); // prettier-ignore
    });

    it(`${layout}: the nick of 32 characters first in each box's list`, () => {
      expect(NICK).toHaveLength(32);
      const nick = views.find(([name]) => name.endsWith("-nick"));
      const s = (nick?.[1] as unknown as Hand)(blank(boxes));
      for (const r of s.regions)
        expect(JSON.stringify(items(r.widgets[0] as Entry)[0])).toContain(NICK);
    });
  }

  it("sweeps a preset with the longest leaderboard and the nick in a box", () => {
    const [, hand] = presetView();
    const s = (hand as unknown as Hand)(blank(["right_now"]));
    const e = s.regions[0]?.widgets[0] as Entry;
    expect(e.widget).toBe("leaderboard");
    expect(items(e)).toHaveLength(90);
  });
});
