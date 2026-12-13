/**
 * Boxes waiting for their source (contracts/screen.md, Box sizes and hidden boxes): a box of
 * statistics only, all of them empty, with the default idle, leaves the composed state, so a
 * Dashboard waiting for the bot's data (#389) does not repeat the header's logo in four boxes.
 * Its cells go to the hero when it can fill them (build.ts), else to the box beside it, by runs,
 * so the result never depends on the regions' order.
 */
import type { Area, Layout, LayoutRegion, WidgetEntry } from "./layouts.js";

/** The types whose source is the bot's presence data: the ones a box may wait for. */
const STATISTICS = new Set(["stats", "now_playing", "top_games", "activity_graph", "voice_rooms"]);

/**
 * A waiting region: its widgets are all statistics and all empty, and its idle is `logo`. An
 * unknown idle draws `logo` (build.ts), so it waits too; `blank`, `next` and `collapse` keep the
 * box drawn, the zone's way to opt out. `isEmpty` is asked only once the types are all
 * statistics, so no other region's views are built twice.
 */
export function isWaiting<W extends { widget: string }>(
  widgets: readonly W[],
  idle: string,
  isEmpty: (widget: W) => boolean,
): boolean {
  return (
    idle === "logo" &&
    widgets.length > 0 &&
    widgets.every((w) => STATISTICS.has(w.widget)) &&
    widgets.every(isEmpty)
  );
}

/**
 * A layout with a box of statistics only, so Studio can say where its statistics come from: the
 * bot's counts (#851). The note under the picked layout follows the source itself: it shows only
 * while such a box waits for data (`waitsWhileEmpty`).
 */
export const hasStatisticsBoxes = (layout: Layout): boolean =>
  layout.regions.some(
    (r) => r.widgets.length > 0 && r.widgets.every((w) => STATISTICS.has(w.widget)),
  );

/** A layout taller than it is wide (its `aspect`, width:height): a portrait one. */
export function isUpright(layout: Layout): boolean {
  const [w = 0, h = 0] = layout.aspect.split(":").map(Number);
  return h > w;
}

const rowsMatch = (a: Area, b: Area): boolean => a.row === b.row && a.rows === b.rows;

interface Run {
  layer: number;
  area: Area;
}

/**
 * Groups of waiting regions of one layer over the same rows that touch side by side, left to
 * right, then top to bottom: the hand-over takes them in this order and finds neighbours on the
 * areas grown so far, so a tie left to the regions' order changed the result (#1154).
 */
function runs(waiting: readonly LayoutRegion[]): Run[] {
  const sorted = [...waiting].sort(
    (a, b) =>
      a.area.column - b.area.column || a.area.row - b.area.row || (a.layer ?? 0) - (b.layer ?? 0),
  );
  const out: Run[] = [];
  for (const r of sorted) {
    const layer = r.layer ?? 0;
    const run = out.find(
      (o) =>
        o.layer === layer &&
        rowsMatch(o.area, r.area) &&
        o.area.column + o.area.columns === r.area.column,
    );
    if (run === undefined) out.push({ layer, area: { ...r.area } });
    else run.area = { ...run.area, columns: r.area.column + r.area.columns - run.area.column };
  }
  return out;
}

const columnsMatch = (a: Area, b: Area): boolean =>
  a.column === b.column && a.columns === b.columns;

/** A box of the coming hours only, or the run of show (#1088): the pair one box draws. */
const only = (ws: readonly WidgetEntry[], type: string) =>
  ws.length > 0 && ws.every((w) => w.widget === type);
export const showsRunOfShow = (ws: readonly WidgetEntry[]): boolean =>
  ws.some((w) => w.widget === "agenda_now");

/**
 * A run of show big enough for its pages takes a waiting box's column (#1088, frame 01c): a third
 * of the screen each way, the player's floor for its Hours page (player/src/run-of-show.ts). A
 * strip (Hero's, Ambient's) keeps its one page and its size.
 */
export const takesColumn = (r: LayoutRegion, ws: readonly WidgetEntry[], layout: Layout): boolean =>
  showsRunOfShow(ws) &&
  r.area.columns * 3 >= layout.grid.columns &&
  r.area.rows * 3 >= layout.grid.rows;

/**
 * The coming hours stacked on the run of show fold into it (#1088, frame 01c): the run of show
 * draws them as its Hours page, so the two boxes are one over both their cells.
 */
export function foldedLine(
  boxes: readonly LayoutRegion[],
  widgetsOf: (r: LayoutRegion) => readonly WidgetEntry[],
  grid: { columns: number; rows: number },
): LayoutRegion[] {
  const out = [...boxes];
  // Top to bottom, into the run of show above before the one below: a run of show grown by one
  // line meets the next, so the regions' order must not decide which comes first (#1154). A line
  // above the one folded meets it only then: the lines are tried again until none folds (#1159).
  let lines = boxes
    .filter((r) => only(widgetsOf(r), "agenda_timeline"))
    .sort((a, b) => a.area.row - b.area.row || a.area.column - b.area.column);
  for (let folded = true; folded;) {
    const before = lines.length;
    lines = lines.filter((line) => !fold(out, line, widgetsOf, grid));
    folded = lines.length < before;
  }
  return out;
}

/** Folds `line` into the run of show above or below it in `out`, if one takes it. */
function fold(
  out: LayoutRegion[],
  line: LayoutRegion,
  widgetsOf: (r: LayoutRegion) => readonly WidgetEntry[],
  grid: { columns: number; rows: number },
): boolean {
  const takes = (r: LayoutRegion): boolean =>
    showsRunOfShow(widgetsOf(r)) &&
    // Folded into a box too small for its Hours page, the line would never be drawn.
    r.area.columns * 3 >= grid.columns &&
    r.area.rows * 3 >= grid.rows &&
    (r.layer ?? 0) === (line.layer ?? 0) &&
    columnsMatch(r.area, line.area);
  const above = out.findIndex((r) => takes(r) && r.area.row + r.area.rows === line.area.row);
  const at =
    above >= 0
      ? above
      : out.findIndex((r) => takes(r) && r.area.row === line.area.row + line.area.rows);
  const show = out[at];
  if (show === undefined) return false;
  const row = Math.min(show.area.row, line.area.row);
  out[at] = { ...show, area: { ...show.area, row, rows: show.area.rows + line.area.rows } };
  out.splice(out.indexOf(line), 1);
  return true;
}

/**
 * Runs over exactly the same columns that touch one above the other, joined (#984), each with the
 * runs it joins, so a joined run handed takes its parts out of those left.
 */
function stacks(left: readonly Run[]): (Run & { parts: Run[] })[] {
  const out: (Run & { parts: Run[] })[] = [];
  for (const r of [...left].sort((a, b) => a.area.row - b.area.row)) {
    const run = out.find(
      (o) =>
        o.layer === r.layer &&
        columnsMatch(o.area, r.area) &&
        o.area.row + o.area.rows === r.area.row,
    );
    if (run === undefined) out.push({ layer: r.layer, area: { ...r.area }, parts: [r] });
    else {
      run.area = { ...run.area, rows: r.area.row + r.area.rows - run.area.row };
      run.parts.push(r);
    }
  }
  return out;
}

/**
 * The drawn regions with the waiting ones' cells handed over: each run to the drawn region of its
 * layer over exactly its rows that touches it on the left, else on the right, else to nobody (the
 * background). On a `stacked` layout (a portrait one, whose boxes span its width, so no run has a
 * box beside it), the runs left so far join with those above and below them, and each goes to the
 * drawn region over exactly its columns that touches it above, else below (#984): a blank band
 * across the screen, or a logo box under the hero, is what the background would show there.
 * Neighbours are found on the areas as grown so far: a region given two runs (one on each side)
 * takes both, one that grew over other rows or columns takes no run that would carry it over
 * another box (#1121), and a run that met no taker is offered again once another has grown (#1159).
 */
export function handedOver(
  regions: readonly LayoutRegion[],
  waitingIds: ReadonlySet<string>,
  stacked = false,
  wantsColumn: (r: LayoutRegion) => boolean = () => false,
): readonly LayoutRegion[] {
  if (waitingIds.size === 0) return regions;
  const drawn = regions.filter((r) => !waitingIds.has(r.id));
  const grown = new Map<LayoutRegion, Area>();
  const areaOf = (r: LayoutRegion): Area => grown.get(r) ?? r.area;
  /** Hands `run` to the run of show over its columns, else the box beside it: false if none. */
  const handTo = ({ layer, area: run }: Run): boolean => {
    // A list that takes its column (#1088, frame 01c: the run of show) goes first, the one above
    // before the one below, as in the stacked pass: by place, never by the regions' order.
    const inColumn = (r: LayoutRegion): boolean =>
      wantsColumn(r) && (r.layer ?? 0) === layer && columnsMatch(areaOf(r), run);
    const column =
      drawn.find((r) => inColumn(r) && areaOf(r).row + areaOf(r).rows === run.row) ??
      drawn.find((r) => inColumn(r) && areaOf(r).row === run.row + run.rows);
    if (column !== undefined) {
      const area = areaOf(column);
      const top = Math.min(area.row, run.row);
      const foot = Math.max(area.row + area.rows, run.row + run.rows);
      grown.set(column, { ...area, row: top, rows: foot - top });
      return true;
    }
    const sameRows = (r: LayoutRegion): boolean =>
      (r.layer ?? 0) === layer && rowsMatch(areaOf(r), run);
    const taker =
      drawn.find((r) => sameRows(r) && areaOf(r).column + areaOf(r).columns === run.column) ??
      drawn.find((r) => sameRows(r) && areaOf(r).column === run.column + run.columns);
    if (taker === undefined) return false;
    const area = areaOf(taker);
    const start = Math.min(area.column, run.column);
    const end = Math.max(area.column + area.columns, run.column + run.columns);
    grown.set(taker, { ...area, column: start, columns: end - start });
    return true;
  };
  /** Hands a joined `run` to the box over its columns above it, else below: false if none. */
  const handUpright = ({ layer, area: run }: Run): boolean => {
    const sameColumns = (r: LayoutRegion): boolean =>
      (r.layer ?? 0) === layer && columnsMatch(areaOf(r), run);
    const taker =
      drawn.find((r) => sameColumns(r) && areaOf(r).row + areaOf(r).rows === run.row) ??
      drawn.find((r) => sameColumns(r) && areaOf(r).row === run.row + run.rows);
    if (taker === undefined) return false;
    const area = areaOf(taker);
    const top = Math.min(area.row, run.row);
    const foot = Math.max(area.row + area.rows, run.row + run.rows);
    grown.set(taker, { ...area, row: top, rows: foot - top });
    return true;
  };
  // A box grown by one run may meet another it did not before: the run of show made as wide as
  // the run above it, as tall as a run that waited beyond the one it took, or a box grown down in
  // the stacked pass now over a run's rows beside it. The runs left are tried again, beside first,
  // the stacked pass only once none is handed beside, until none is handed (#1159).
  let left = runs(regions.filter((r) => waitingIds.has(r.id)));
  for (let handed = true; handed;) {
    const before = left.length;
    left = left.filter((run) => !handTo(run));
    if (stacked && left.length === before) {
      const taken = new Set(
        stacks(left)
          .filter(handUpright)
          .flatMap((s) => s.parts),
      );
      left = left.filter((run) => !taken.has(run));
    }
    handed = left.length < before;
  }
  return drawn.map((r) => {
    const area = grown.get(r);
    return area === undefined ? r : { ...r, area };
  });
}
