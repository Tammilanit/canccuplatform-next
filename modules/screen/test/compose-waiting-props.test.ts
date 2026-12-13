// The waiting boxes' rules on every layout (#1154), not only the cases of the last bug (#1002,
// #1091, #1139): over the built-ins, landscape and portrait, every set of boxes waiting, with
// and without the run of show and a showcase, and over zones tiled at random. Seeded: a failure
// names its case, and the seed runs it again.
import { describe, expect, it } from "vitest";
import { buildRegions } from "../src/compose/build.js";
import type { BuildInput } from "../src/compose/build.js";
import { BUILT_IN_LAYOUTS } from "../src/compose/layouts.js";
import type { Area, Layout, LayoutRegion } from "../src/compose/layouts.js";
import { traded } from "../src/compose/showcase.js";
import {
  foldedLine,
  handedOver,
  isUpright,
  runs,
  showsRunOfShow,
  takesColumn,
  touchesAboveOrBelow,
  touchesBeside,
} from "../src/compose/waiting.js";
import { facts, overlapping } from "./waiting-kit.js";
import {
  covers,
  mirrored,
  pick,
  random,
  shuffle,
  subset,
  subsets,
  tiling,
} from "./waiting-props-kit.js";

interface Case {
  regions: readonly LayoutRegion[];
  waiting: ReadonlySet<string>;
  stacked: boolean;
  /** The run of show takes its column (takesColumn) when on. */
  runOfShow: boolean;
  grid: Layout["grid"];
}

const caseText = (name: string, c: Case): string =>
  `${name}: ${JSON.stringify({
    waiting: [...c.waiting],
    stacked: c.stacked,
    runOfShow: c.runOfShow,
    regions: c.regions.map((r) => ({
      id: r.id,
      area: r.area,
      layer: r.layer ?? 0,
      widgets: r.widgets.map((w) => w.widget),
    })),
  })}`;

const areaMap = (regions: readonly { id: string; area: Area }[]): Record<string, Area> =>
  Object.fromEntries(regions.map((r) => [r.id, r.area]));

const handOver = (c: Case, regions = c.regions): readonly LayoutRegion[] => {
  const layout = { grid: c.grid } as Layout;
  return handedOver(regions, c.waiting, c.stacked, (r) =>
    c.runOfShow ? takesColumn(r, r.widgets, layout) : false,
  );
};

/** Whether `a` and `b` touch one above the other over exactly the same columns. */
const stackedOn = (a: Area, b: Area): boolean =>
  a.column === b.column &&
  a.columns === b.columns &&
  (a.row + a.rows === b.row || b.row + b.rows === a.row);

/** The waiting boxes joined side by side over the same rows and layer: the runs handed over. */
function waitingRuns(c: Case): { layer: number; area: Area }[] {
  const out: { layer: number; area: Area }[] = [];
  const waiting = c.regions.filter((r) => c.waiting.has(r.id));
  for (const r of [...waiting].sort((a, b) => a.area.column - b.area.column)) {
    const layer = r.layer ?? 0;
    const run = out.find(
      (o) =>
        o.layer === layer &&
        o.area.row === r.area.row &&
        o.area.rows === r.area.rows &&
        o.area.column + o.area.columns === r.area.column,
    );
    if (run === undefined) out.push({ layer, area: { ...r.area } });
    else run.area = { ...run.area, columns: r.area.column + r.area.columns - run.area.column };
  }
  return out;
}

/** Whether `a` and `b` touch side by side over exactly the same rows. */
const besideOf = (a: Area, b: Area): boolean =>
  a.row === b.row &&
  a.rows === b.rows &&
  (a.column + a.columns === b.column || b.column + b.columns === a.column);

/**
 * Nothing left blank (#1166): no waiting run is left to the background while a drawn box touching
 * it along a whole side could take it: a box beside it over exactly its rows, a run of show over
 * exactly its columns above or below (#1159), or on a stacked layout any box so (#984). The
 * boxes are taken as grown, so one grown by another run must take the runs it then meets.
 */
function nothingLeftBlank(c: Case, out: readonly LayoutRegion[], text: string): void {
  const layout = { grid: c.grid } as Layout;
  const own = new Map(c.regions.map((r) => [r.id, r]));
  const show = (id: string): boolean => {
    const r = own.get(id) as LayoutRegion;
    return c.runOfShow && takesColumn(r, r.widgets, layout);
  };
  for (const run of waitingRuns(c)) {
    const onLayer = out.filter((r) => (r.layer ?? 0) === run.layer);
    if (onLayer.some((r) => covers(r.area, run.area))) continue;
    const taker = onLayer.find(
      (r) =>
        besideOf(r.area, run.area) || ((c.stacked || show(r.id)) && stackedOn(r.area, run.area)),
    );
    expect(taker?.id, `the run at ${JSON.stringify(run.area)} is left blank; ${text}`).toBe(
      undefined,
    );
  }
}

const cellsOf = (regions: readonly { area: Area }[]): number =>
  regions.reduce((sum, r) => sum + r.area.columns * r.area.rows, 0);

/**
 * The most cells the runs can hand over (#1177), by trying every order of every legal hand-over:
 * a run to a drawn box of its layer, matched on its area as grown so far, beside it over its
 * rows, or above or below over its columns when that box takes its column or the layout is
 * stacked. Compose's own rules say what is legal; its search is not used.
 */
function mostCells(c: Case): number {
  const layout = { grid: c.grid } as Layout;
  const drawn = c.regions.filter((r) => !c.waiting.has(r.id));
  const left = runs(c.regions.filter((r) => c.waiting.has(r.id)));
  const seen = new Map<string, number>();
  const most = (areas: readonly Area[], taken: readonly boolean[]): number => {
    const key = JSON.stringify([areas, taken]);
    const known = seen.get(key);
    if (known !== undefined) return known;
    let best = 0;
    left.forEach((run, i) => {
      if (taken[i] === true) return;
      drawn.forEach((r, j) => {
        const a = areas[j] as Area;
        const vertical = c.stacked || (c.runOfShow && takesColumn(r, r.widgets, layout));
        const legal =
          (r.layer ?? 0) === run.layer &&
          (touchesBeside(a, run.area) || (vertical && touchesAboveOrBelow(a, run.area)));
        if (!legal) return;
        const column = Math.min(a.column, run.area.column);
        const row = Math.min(a.row, run.area.row);
        const grown = {
          column,
          row,
          columns: Math.max(a.column + a.columns, run.area.column + run.area.columns) - column,
          rows: Math.max(a.row + a.rows, run.area.row + run.area.rows) - row,
        };
        const then = most(
          areas.map((x, k) => (k === j ? grown : x)),
          taken.map((x, k) => x || k === i),
        );
        best = Math.max(best, run.area.columns * run.area.rows + then);
      });
    });
    seen.set(key, best);
    return best;
  };
  return most(
    drawn.map((r) => r.area),
    left.map(() => false),
  );
}

/** The fewest cells blank (#1177): the drawn boxes cover as many cells as the oracle finds. */
function fewestBlank(c: Case, out: readonly LayoutRegion[], text: string): void {
  const drawn = c.regions.filter((r) => !c.waiting.has(r.id));
  expect(cellsOf(out), `cells are left blank that another hand-over draws; ${text}`).toBe(
    cellsOf(drawn) + mostCells(c),
  );
}

/** Mirrors (#1166): the layout mirrored top to bottom or left to right gives the result mirrored. */
function mirrors(c: Case, out: readonly LayoutRegion[], text: string): void {
  for (const axis of ["rows", "columns"] as const) {
    const flip = (rs: readonly LayoutRegion[]) =>
      rs.map((r) => ({ ...r, area: mirrored(r.area, c.grid, axis) }));
    expect(
      areaMap(handOver(c, flip(c.regions))),
      `mirrored by ${axis}, the result is not mirrored; ${text}`,
    ).toEqual(areaMap(flip(out)));
  }
}

/**
 * The four rules (#1153), nothing left blank and mirrors (#1166), the fewest cells blank (#1177):
 * checked on one case, the failing one named.
 */
function check(name: string, c: Case, order: () => readonly LayoutRegion[]): void {
  const text = caseText(name, c);
  expect(overlapping(c.regions), `the case itself overlaps; ${text}`).toEqual([]);
  const out = handOver(c);
  expect(overlapping(out), `a grown box overlaps another; ${text}`).toEqual([]);
  const before = areaMap(c.regions);
  for (const r of out) {
    const own = before[r.id] as Area;
    expect(covers(r.area, own), `${r.id} no longer covers its own area; ${text}`).toBe(true);
  }
  expect(
    out.map((r) => r.id),
    `the drawn boxes are not those left; ${text}`,
  ).toEqual(c.regions.filter((r) => !c.waiting.has(r.id)).map((r) => r.id));
  const shuffled = order();
  expect(areaMap(handOver(c, shuffled)), `the regions' order changes the result; ${text}`).toEqual(
    areaMap(out),
  );
  if (c.waiting.size === 0)
    expect(out, `nothing waits, yet a box grew; ${text}`).toEqual(c.regions);
  nothingLeftBlank(c, out, text);
  fewestBlank(c, out, text);
  mirrors(c, out, text);
}

describe("the hand-over's rules on every built-in layout", () => {
  it("holds for every set of waiting boxes, every hero trade, the run of show on and off", () => {
    const rnd = random(1154);
    let cases = 0;
    for (const layout of BUILT_IN_LAYOUTS) {
      const ids = layout.regions.map((r) => r.id);
      for (const heroRegion of [null, ...ids]) {
        const regions = traded(layout.regions, {}, heroRegion);
        for (const waiting of subsets(ids)) {
          for (const runOfShow of [false, true]) {
            const c = {
              regions,
              waiting: new Set(waiting),
              stacked: isUpright(layout),
              runOfShow,
              grid: layout.grid,
            };
            check(`${layout.id}, hero in ${String(heroRegion)}`, c, () => shuffle(rnd, regions));
            cases++;
          }
        }
      }
    }
    expect(cases).toBeGreaterThan(1000);
  });
});

describe("the hand-over's rules on zones tiled at random", () => {
  // The zone's own box sizes may tile a grid any way (#405): the rules hold on all of them.
  it.each([1, 2, 3, 4])("holds for 6,000 tilings, seed %i", (seed) => {
    const rnd = random(seed);
    for (let i = 0; i < 6000; i++) {
      const grid = pick(rnd, [
        { columns: 12, rows: 12 },
        { columns: 6, rows: 16 },
        { columns: 4, rows: 4 },
      ]);
      const regions = tiling(rnd, grid);
      const c = {
        regions,
        waiting: new Set(subset(rnd, regions).map((r) => r.id)),
        stacked: rnd() < 0.5,
        runOfShow: rnd() < 0.5,
        grid,
      };
      check(`seed ${String(seed)}, case ${String(i)}`, c, () => shuffle(rnd, regions));
    }
  });
});

/**
 * No line of the coming hours is left as its own box while a run of show big enough for its Hours
 * page touches it over its columns (#1159): a run of show grown by one line takes the next too.
 */
function linesEndInAShow(
  folded: readonly LayoutRegion[],
  grid: Layout["grid"],
  text: string,
): void {
  // The run of show by compose's own rule (showsRunOfShow), so a box it counts is counted here.
  const shows = (r: LayoutRegion) =>
    showsRunOfShow(r.widgets) && r.area.columns * 3 >= grid.columns && r.area.rows * 3 >= grid.rows;
  const isLine = (r: LayoutRegion) => r.widgets.every((w) => w.widget === "agenda_timeline");
  for (const line of folded.filter(isLine)) {
    const show = folded.find(
      (r) => shows(r) && (r.layer ?? 0) === (line.layer ?? 0) && stackedOn(r.area, line.area),
    );
    expect(show?.id, `${line.id} is not folded into the run of show; ${text}`).toBe(undefined);
  }
}

describe("the coming hours fold into the run of show on zones tiled at random", () => {
  it("does not depend on the regions' order, folds over no other box, and leaves no line out", () => {
    const rnd = random(1088);
    for (let i = 0; i < 10_000; i++) {
      const grid = pick(rnd, [
        { columns: 12, rows: 12 },
        { columns: 6, rows: 16 },
      ]);
      const regions = tiling(rnd, grid);
      const text = `case ${String(i)}: ${JSON.stringify(regions)}`;
      const folded = foldedLine(regions, (r) => r.widgets, grid);
      expect(overlapping(folded), `a fold overlaps a box; ${text}`).toEqual([]);
      const again = foldedLine(shuffle(rnd, regions), (r) => r.widgets, grid);
      expect(areaMap(again), `the regions' order changes the fold; ${text}`).toEqual(
        areaMap(folded),
      );
      linesEndInAShow(folded, grid, text);
    }
  });
});

describe("the composed boxes' rules on every built-in layout", () => {
  const STATS = [{ widget: "stats" }];
  const CLOCK = [{ widget: "clock" }];
  const SHOW = [{ widget: "agenda_now" }];

  /** The zone: the boxes in `waiting` show only empty statistics, the others something else. */
  function input(
    layout: Layout,
    waiting: readonly string[],
    runOfShow: boolean,
    heroRegion: string | null,
    portrait: boolean,
    showcase?: "keep",
  ): BuildInput {
    const regions = Object.fromEntries(
      layout.regions.map((r) => {
        const show = runOfShow && r.widgets.some((w) => w.widget === "agenda_now");
        return [r.id, { widgets: waiting.includes(r.id) ? STATS : show ? SHOW : CLOCK }];
      }),
    );
    return {
      zone: { key: "main", layoutId: layout.id, regions, header: "shared", heroRegion },
      windowLayoutId: null,
      themeLayouts: [],
      portrait,
      facts,
      ...(showcase === undefined ? {} : { showcase }),
    };
  }

  it("never overlaps, keeps each box over its own area, and grows nothing with none waiting", () => {
    const rnd = random(4511);
    for (const layout of BUILT_IN_LAYOUTS) {
      const ids = layout.regions.map((r) => r.id);
      for (let i = 0; i < 300; i++) {
        const waiting = i === 0 ? [] : subset(rnd, ids);
        const heroRegion = rnd() < 0.5 ? null : pick(rnd, ids);
        const runOfShow = rnd() < 0.5;
        const showcase = rnd() < 0.5 ? "keep" : undefined;
        const portrait = rnd() < 0.5;
        const given = input(layout, waiting, runOfShow, heroRegion, portrait, showcase);
        const text = `${layout.id}: ${JSON.stringify({ waiting, heroRegion, runOfShow, showcase, portrait })}`; // prettier-ignore
        const out = buildRegions(given).regions.filter((r) => !r.id.startsWith("_"));
        expect(overlapping(out), `boxes overlap; ${text}`).toEqual([]);
        const own = areaMap(traded(layout.regions, given.zone.regions, heroRegion));
        const hero = out.find((r) => r.role === "hero");
        // The hero fills first (contracts/screen.md): grown as for a showcase, the boxes it keeps
        // stack beside it by the growth's rule, so only the hero then keeps its own area.
        const filled = hero !== undefined && !covers(own[hero.id] as Area, hero.area);
        for (const r of filled ? [hero] : out) {
          expect(covers(r.area, own[r.id] as Area), `${r.id} left its own area; ${text}`).toBe(
            true,
          );
        }
        if (waiting.length === 0) expect(areaMap(out), `a box grew; ${text}`).toEqual(own);
      }
    }
  });
});
