// The Dashboard's pool boxes in the screen shots (#977): the boxes compose gives with 3, 4 and 8
// live widgets, each live widget in one box only (src/compose/pool-share.ts), and "Playing now"
// with 5 and 8 games in each shape of box it lands in. Handed, as the demo stack has no bot for
// the statistics (handed.mjs); test/compose-pool-share.test.ts holds POOL_BOXES to compose's own
// answer.
import { timelineFields } from "../../src/compose/timeline.ts";
import { aroundNow } from "./day.mjs";
import { GRAPH_DRAWN, GRAPH_HANDS } from "./graph-shots.mjs";
import { unitsOf } from "./coming-hours.mjs";
import { DASHBOARD_HANDS, SAMPLE, inBox } from "./handed.mjs";
import { OVERLAY_HANDS } from "./overlay-shots.mjs";
import { FILL_DRAWN, FILL_HANDS, FRAME_HANDS } from "./box-fill-shots.mjs";
import { FRAME_DRAWN } from "./redesign-frames.mjs";
import { REDESIGN_DRAWN, withChips } from "./redesign-shots.mjs";
import { playingGames } from "./playing-fixture.mjs";

export { FILL_CHECKS } from "./box-fill-shots.mjs";

const at = (column, row, columns, rows) => ({ column, row, columns, rows });

/** Each count's boxes: id, role, area, and the widget types of its share, as compose plays them. */
export const POOL_BOXES = {
  // The coming hours are the run of show's Hours page (#1088), no box's share of their own.
  3: [
    ["hero", "hero", at(1, 2, 8, 10), ["countdown"]],
    ["rail", "rail", at(9, 2, 4, 10), ["agenda_now"]],
  ],
  4: [
    ["hero", "hero", at(1, 2, 8, 10), ["countdown"]],
    ["right_now", null, at(9, 2, 4, 5), ["stats"]],
    ["rail", "rail", at(9, 7, 4, 5), ["agenda_now"]],
  ],
  8: [
    ["hero", "hero", at(1, 2, 4, 5), ["countdown", "now_playing"]],
    ["online", null, at(5, 2, 4, 5), ["activity_graph"]],
    ["voice", null, at(9, 2, 4, 5), ["voice_rooms"]],
    ["top_games", null, at(1, 7, 4, 5), ["top_games"]],
    ["right_now", null, at(5, 7, 4, 5), ["stats"]],
    ["rail", "rail", at(9, 7, 4, 5), ["agenda_now"]],
  ],
};

/** The built-in Dashboard's turns (contracts/screen.md, The pool, Turn lengths). */
const DWELL = { hero: 45, online: 40, voice: 50, top_games: 35, right_now: 55, rail: 30 };
const POOLED = new Set(Object.keys(DWELL));

/** "Playing now" with `n` games, as the redesign's frames draw them (playing-fixture.mjs). */
const playing = (n) => ({ available: true, games: playingGames(n) });

/** A widget of `type` for a box at `area`: the server's own schedule, the sample statistics. */
function widgetOf(s, type, area, games) {
  // A view handed whole (pvb-shots.mjs): built for its box.
  if (typeof type === "function") return type(s, area);
  const entry = (view, dwell = 15) => ({ widget: type, template: null, embed: null, dwell_seconds: dwell, stale_after_seconds: null, view: { ...view, qr: null, stale: false, empty: false } }); // prettier-ignore
  if (type === "now_playing") return entry(playing(games));
  // The run of show with both pages (#1088, frames 10a and 10b): the demo's rows, the line's hours.
  if (type === "run_of_show") {
    const rows = widgetOf(s, "agenda_now", area, games);
    return { ...rows, view: { ...rows.view, hours: widgetOf(s, "agenda_timeline", area, games).view } }; // prettier-ignore
  }
  if (type === "agenda_timeline") {
    const now = Date.now();
    const time = (iso) =>
      new Intl.DateTimeFormat("en-GB", { timeZone: s.tenant.time_zone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(Date.parse(iso)); // prettier-ignore
    const fields = timelineFields(aroundNow(now), { nowMs: now, timeZone: s.tenant.time_zone, zoneKey: s.zone?.key, unitsWide: unitsOf(area.columns), orders: [], time }); // prettier-ignore
    if (fields === null) throw new Error("the fixture's run of show left the coming hours empty");
    return entry(fields);
  }
  if (SAMPLE[type] !== undefined) return inBox(entry(SAMPLE[type]), area);
  const own = s.regions.flatMap((r) => r.widgets).find((w) => w.widget === type && !w.view.empty && w.view.highlight !== true); // prettier-ignore
  if (own === undefined) throw new Error(`the demo zone has no ${type} to hand the Dashboard`);
  return own;
}

/** The server's state with the Dashboard's pool boxes `boxes` instead of its own. */
export function withBoxes(s, boxes, games) {
  const rail = s.regions.find((r) => r.id === "rail");
  if (rail === undefined || s.layout?.id !== "dashboard")
    throw new Error("the demo zone is not on the Dashboard");
  const drawn = boxes.map(([id, role, area, types, dwells]) => ({
    ...rail, id, role, area, rotation: "director", idle: "logo", idle_view: null, claim: null,
    widgets: types.map((t, i) => ({ ...widgetOf(s, t, area, games), dwell_seconds: dwells?.[i] ?? DWELL[id] })),
    order: types.map((_, i) => i),
  })); // prettier-ignore
  const at = s.regions.findIndex((r) => POOLED.has(r.id));
  const rest = s.regions.filter((r) => !POOLED.has(r.id));
  return { ...s, regions: [...rest.slice(0, at), ...drawn, ...rest.slice(at)] };
}

/** The eight-widget Dashboard with box `id` given `types` instead, at `area` if said. */
const swapped = (id, types, dwells, area) =>
  POOL_BOXES[8].flatMap(([box, role, own, list]) => {
    if (box === id) return [[box, role, area ?? own, types, dwells]];
    // The hero keeps its next item; Online over Voice's cells leaves no Voice.
    if (box === "hero") return [[box, role, own, ["countdown"]]];
    return area !== undefined && box === "voice" ? [] : [[box, role, own, list]];
  });

/**
 * "Playing now" in a box of each shape (#977), the rest of the Dashboard as with eight live
 * widgets: the hero beside its next item, its turn marks drawn (the countdown's turn a few
 * seconds an hour, so the shot finds the games); a box of no role; the rail; a box wide over its
 * neighbour's cells, as Online takes Voice's.
 */
const SHAPES = {
  hero: swapped("hero", ["now_playing", "countdown"], [3595, 5]),
  box: swapped("right_now", ["now_playing"]),
  rail: swapped("rail", ["now_playing"]),
  wide: swapped("online", ["now_playing"], undefined, at(5, 2, 8, 5)),
};

/** Four live widgets, the rail on the run of show with its Hours page. */
const RUN_OF_SHOW = POOL_BOXES[4].map(([id, role, area, types]) => [id, role, area, id === "rail" ? ["run_of_show"] : types]); // prettier-ignore

/** The views, each with what it is handed (screens.mjs, `handed`). */
export const POOL_HANDS = {
  // The redesign's frames no other view draws (#1088, redesign-shots.mjs).
  "dashboard-run-of-show-next": (s) => withBoxes(s, RUN_OF_SHOW, 6),
  "dashboard-run-of-show-hours": (s) => withBoxes(s, RUN_OF_SHOW, 6),
  "dashboard-header-chips": (s) => withChips(withBoxes(s, POOL_BOXES[8], 6)),
  ...Object.fromEntries(
    Object.entries(POOL_BOXES).map(([n, boxes]) => [`dashboard-pool-${n}`, (s) => withBoxes(s, boxes, 6)]),
  ),
  ...Object.fromEntries(
    [5, 8].flatMap((games) =>
      Object.entries(SHAPES).map(([shape, boxes]) => [`dashboard-playing-${games}-${shape}`, (s) => withBoxes(s, boxes, games)]),
    ),
  ),
}; // prettier-ignore

/** The frames' Dashboard view: the small box with 8 games (r2-10c), the shot of dashboard-playing-8-box. */
const FRAME_DASH_HANDS = { "frame-r2-10c": POOL_HANDS["dashboard-playing-8-box"] };

/** What each view draws before its shot, the graphs' (#987) and the filled boxes' (#980) too. */
export const POOL_DRAWN = {
  ...Object.fromEntries(
    Object.keys(POOL_HANDS).map((view) => [
      view,
      view.includes("playing") ? ".lanstage-widget--now_playing .lanstage-widget__row" : ".lanstage-region--rail .lanstage-widget",
    ]),
  ),
  ...GRAPH_DRAWN,
  ...FILL_DRAWN,
  ...REDESIGN_DRAWN,
  ...FRAME_DRAWN,
}; // prettier-ignore

/**
 * The Dashboard's handed views, the pool's, the graphs', the overlays' and the filled boxes' (on the
 * Pulse too) with them (screens.mjs).
 */
export const ALL_DASHBOARD_HANDS = {
  ...DASHBOARD_HANDS,
  ...POOL_HANDS,
  ...GRAPH_HANDS,
  ...OVERLAY_HANDS,
  ...FILL_HANDS,
  ...FRAME_HANDS,
  ...FRAME_DASH_HANDS,
};
