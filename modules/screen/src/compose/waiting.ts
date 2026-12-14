/**
 * Boxes waiting for their source (contracts/screen.md, Box sizes and hidden boxes): a box of
 * statistics only, all of them empty, with the default idle, leaves the composed state, so a
 * Dashboard waiting for the bot's data (#389) does not repeat the header's logo in four boxes.
 * Its cells go to the hero when it can fill them (build.ts), else by runs to a box beside, above
 * or below it (handedOver), so the result depends on neither the regions' order nor a mirror.
 */
import { joined, mostCells } from "./hand-over-search.js";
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

export interface Run {
  layer: number;
  area: Area;
  /** The first id of its regions: a name for the run that neither order nor mirror changes. */
  id: string;
}

/**
 * Groups of waiting regions of one layer over the same rows that touch side by side: each whole
 * chain, built left to right, so neither the regions' order nor a mirror changes them (#1154).
 */
export function runs(waiting: readonly LayoutRegion[]): Run[] {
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
    if (run === undefined) out.push({ layer, area: { ...r.area }, id: r.id });
    else {
      run.area = { ...run.area, columns: r.area.column + r.area.columns - run.area.column };
      if (r.id < run.id) run.id = r.id;
    }
  }
  return out;
}

const columnsMatch = (a: Area, b: Area): boolean =>
  a.column === b.column && a.columns === b.columns;

/**
 * A box of the coming hours only (a line), or the run of show (#1088): the pair one box draws. A
 * box of no widgets is no line.
 */
export const isLine = (ws: readonly WidgetEntry[]): boolean =>
  ws.length > 0 && ws.every((w) => w.widget === "agenda_timeline");
export const showsRunOfShow = (ws: readonly WidgetEntry[]): boolean =>
  ws.some((w) => w.widget === "agenda_now");

/**
 * A run of show big enough for its pages takes a waiting box's column (#1088, frame 01c): a third
 * of the screen each way, the player's floor for its Hours page (player/src/run-of-show.ts). A
 * strip (Hero's, Ambient's) keeps its one page and its size.
 */
export const takesColumn = (
  r: LayoutRegion,
  ws: readonly WidgetEntry[],
  grid: Layout["grid"],
): boolean =>
  showsRunOfShow(ws) && r.area.columns * 3 >= grid.columns && r.area.rows * 3 >= grid.rows;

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
    .filter((r) => isLine(widgetsOf(r)))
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
    // Folded into a box too small for its Hours page, the line would never be drawn.
    takesColumn(r, widgetsOf(r), grid) &&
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
function stacks(left: readonly Run[]): Part[] {
  const out: Part[] = [];
  for (const r of [...left].sort((a, b) => a.area.row - b.area.row)) {
    const run = out.find(
      (o) =>
        o.layer === r.layer &&
        columnsMatch(o.area, r.area) &&
        o.area.row + o.area.rows === r.area.row,
    );
    if (run === undefined) out.push({ ...r, area: { ...r.area }, parts: [r] });
    else {
      run.area = { ...run.area, rows: r.area.row + r.area.rows - run.area.row };
      run.parts.push(r);
    }
  }
  return out;
}

type Part = Run & { parts: Run[] };

/**
 * The legal takers' sides (#416, #984, #1088): along the run's whole side, above or below…
 * Exported so the property tests judge by these, not a copy (#1175).
 */
export const touchesAboveOrBelow = (a: Area, run: Area): boolean =>
  columnsMatch(a, run) && (a.row + a.rows === run.row || a.row === run.row + run.rows);
/** …or on its left or right. */
export const touchesBeside = (a: Area, run: Area): boolean =>
  rowsMatch(a, run) &&
  (a.column + a.columns === run.column || a.column === run.column + run.columns);
const cells = (a: Area): number => a.columns * a.rows;

interface Kind {
  /** The taker grows up or down into the run, not sideways. */
  vertical: boolean;
  takes: (taker: Area, r: LayoutRegion, run: Area) => boolean;
}

/**
 * The drawn regions with the waiting ones' cells handed over so that the fewest cells stay blank
 * (#1177). A run goes to a drawn region of its layer that touches it along a whole side, matched
 * on its area as grown so far (#1121), so a region grown by one run may meet another (#1159):
 * - a list that takes its column (#1088, frame 01c: the run of show), above or below it;
 * - a region on its left or right (#416);
 * - on a `stacked` layout (a portrait one, whose boxes span its width, so few runs have a box
 *   beside them), any region above or below it (#984): a blank band across the screen, or a
 *   logo box under the hero, is what the background would show there.
 * Of every way to hand the runs so, the one that draws the most cells wins (hand-over-search.ts).
 * The rules' own choice (byTheRules) stands when it draws as many, or past the search's limit;
 * of other equal ones, the first by the kinds' order above (the stacked kind last), the bigger
 * run, the bigger taker, then by id. So neither the regions' order nor a mirror of the layout
 * decides, and a taker matching the run's whole side never grows over another box.
 */
export function handedOver(
  regions: readonly LayoutRegion[],
  waitingIds: ReadonlySet<string>,
  stacked = false,
  wantsColumn: (r: LayoutRegion) => boolean = () => false,
): readonly LayoutRegion[] {
  if (waitingIds.size === 0) return regions;
  const drawn = regions.filter((r) => !waitingIds.has(r.id));
  const left = runs(regions.filter((r) => waitingIds.has(r.id)));
  const rules = byTheRules(drawn, left, stacked, wantsColumn);
  const takers = [...drawn].sort((a, b) => (a.id < b.id ? -1 : 1));
  const named = [...left].sort((a, b) => (a.id < b.id ? -1 : 1));
  const rank = (r: LayoutRegion, a: Area, run: Run): number => {
    if ((r.layer ?? 0) !== run.layer) return -1;
    if (touchesAboveOrBelow(a, run.area)) return wantsColumn(r) ? 0 : stacked ? 2 : -1;
    return touchesBeside(a, run.area) ? 1 : -1;
  };
  const handed = [...rules].reduce((sum, [r, a]) => sum + cells(a) - cells(r.area), 0);
  // When the rules handed every run no hand-over draws more, so the search is not run (#1190).
  const all = left.reduce((sum, run) => sum + cells(run.area), 0);
  const best =
    handed === all
      ? undefined
      : mostCells(
          takers.map((r) => r.area),
          named.map((run) => run.area),
          (areas, open) =>
            open.flatMap((run) =>
              takers.flatMap((r, taker) => {
                const k = rank(r, areas[taker] as Area, named[run] as Run);
                return k < 0 ? [] : [{ taker, run, rank: k }];
              }),
            ),
        );
  const grown = new Map(rules);
  if (best !== undefined && best.cells > handed) {
    grown.clear();
    best.by.forEach((taker, run) => {
      const r = takers[taker];
      if (r !== undefined) grown.set(r, joined(grown.get(r) ?? r.area, (named[run] as Run).area));
    });
  }
  return drawn.map((r) => {
    const area = grown.get(r);
    return area === undefined ? r : { ...r, area };
  });
}

/**
 * The hand-over by the rules alone, one rule run until nothing changes (#1166), which wins a tie
 * of cells. Each step offers every run left, at once and on the areas as grown so far, to the
 * drawn regions of its layer that touch it along a whole side, by kind in this order: the run of
 * show over its columns; a region over its rows, beside it; only when no run has either, on a
 * stacked layout, the runs joined with those above and below them, to a region over exactly
 * their columns (#984). Of two takers of a run's kind, the bigger takes it, then the first by id.
 * A region picked by runs beside it and above or below it grows one way: the biggest run's, the
 * other waits. The steps go on until none is handed.
 */
function byTheRules(
  drawn: readonly LayoutRegion[],
  runsLeft: readonly Run[],
  stacked: boolean,
  wantsColumn: (r: LayoutRegion) => boolean,
): Map<LayoutRegion, Area> {
  const grown = new Map<LayoutRegion, Area>();
  const areaOf = (r: LayoutRegion): Area => grown.get(r) ?? r.area;
  const column: Kind = { vertical: true, takes: (a, r, run) => wantsColumn(r) && touchesAboveOrBelow(a, run) }; // prettier-ignore
  const beside: Kind = { vertical: false, takes: (a, _, run) => touchesBeside(a, run) };
  const upright: Kind = { vertical: true, takes: (a, _, run) => touchesAboveOrBelow(a, run) };
  /** The part with its taker of the first of `kinds` that has one, if any. */
  const offer = (part: Part, kinds: readonly Kind[]) => {
    for (const kind of kinds) {
      const [taker] = drawn
        .filter((r) => (r.layer ?? 0) === part.layer && kind.takes(areaOf(r), r, part.area))
        .sort((a, b) => cells(areaOf(b)) - cells(areaOf(a)) || (a.id < b.id ? -1 : 1));
      if (taker !== undefined) return [{ taker, part, vertical: kind.vertical }];
    }
    return [];
  };
  let left = runsLeft;
  for (;;) {
    let step = left.flatMap((run) => offer({ ...run, parts: [run] }, [column, beside]));
    if (step.length === 0 && stacked) step = stacks(left).flatMap((s) => offer(s, [upright]));
    if (step.length === 0) break;
    // The biggest run a region was offered sets the way it grows; on a tie, up or down first.
    const way = new Map<LayoutRegion, boolean>();
    const order = (h: (typeof step)[number]) => cells(h.part.area) * 2 + Number(h.vertical);
    for (const h of [...step].sort((a, b) => order(b) - order(a))) {
      if (!way.has(h.taker)) way.set(h.taker, h.vertical);
    }
    const kept = step.filter((h) => way.get(h.taker) === h.vertical);
    for (const { taker, part } of kept) grown.set(taker, joined(areaOf(taker), part.area));
    const taken = new Set(kept.flatMap((h) => h.part.parts));
    left = left.filter((run) => !taken.has(run));
  }
  return grown;
}
