// The screen shots' views (screens.mjs): the themes and sizes each is taken at, and every PNG
// name in the order the run takes them, for the dry run (scripts/demo-screenshots.mjs).
import { DIRECTOR_STRIPS, stripNames } from "./director.mjs";
import { announceViews } from "./announce-levels.mjs";
import { MOTION_VIEWS, STAGE_VIEWS } from "./handed-stage.mjs";
import { LIVING_STRIPS, LIVING_THEMES } from "./living.mjs";
import { EXTRA_VIEWS } from "./handed-extra.mjs";
import { GRAPH_THEMES, GRAPH_VIEWS } from "./graph-shots.mjs";
import { POOL_HANDS } from "./pool-shots.mjs";
import { FILL_VIEWS, LATE_VIEW } from "./box-fill-shots.mjs";
import { FRAME_THEMES, FRAME_VIEWS } from "./redesign-frames.mjs";
import { PVB_THEME, PVB_VIEWS } from "./pvb-shots.mjs";
import { PVB_HOT_WIDE } from "./pvb-hot-game.mjs";
import { TOURNEY_HERO_VIEWS } from "./handed-tourney-hero.mjs";
import { FINAL_WINNER_VIEW } from "./pvb-reveal.mjs";
import { LONE_VIEWS, VIEW as RUN_OF_SHOW_VIEW } from "./hero-run-of-show.mjs";
import { ambientViews } from "./ambient-slide.mjs";
import { FINNISH_VIEWS, finnishName } from "./finnish-views.mjs";

export const THEMES = [
  "terminal",
  "level-up",
  "esports",
  "arcade",
  "synthwave",
  "cozy-lan",
  "daylight",
  "default",
];
// The presets drawn in the same frames as the others and whose own looks the theming group's preset
// shots take (demo-screenshots-presets.mjs): here only the Pulse and the Dashboard, so the screens
// shard stays inside its limit (a full theme costs it about two minutes more). The Theme studio's
// preview has no stage, so only these show Synthwave's sun and grid and the simple presets' hearth
// and sky (plan issue-785 D12, D13).
export const LEAN_THEMES = ["esports", "arcade", "synthwave", "cozy-lan", "daylight"];
export const leanSkips = (theme, view) =>
  LEAN_THEMES.includes(theme) &&
  ["unassigned", "archived", "hero", "split", "ambient"].includes(view);
export const HD = [
  [1920, 1080],
  [1080, 1920],
];
export const UHD = [
  [3840, 2160],
  [2160, 3840],
];
// Every size a view is drawn for; a run takes those `chosen` keeps. The level-up theme, whose
// widgets lie in the flow and whose fonts reach below their line box, is drawn at 4K too (#779).
export function sizesOf(theme) {
  if (theme === "default") return [...HD, ...UHD];
  return theme === "level-up" ? [...HD, UHD[0]] : HD;
}
/** The frames that differ by theme; the others are drawn before any theme reaches the page. */
export const THEMED = ["pulse", "identify", "test-pattern", "offline", "unassigned", "archived"];
export const UNTHEMED = ["pairing", "insecure", "refused", "moved", "unreachable", "check"];
export const CLAIMS = [
  "claim-rail",
  "claim-hero",
  "claim-overlay",
  "claim-takeover",
  "claim-hero-emergency",
];
/**
 * The food box handed a long pizzeria name and pickup note (food.mjs, #775), in every state (#982):
 * 1080p, portrait, 4K.
 */
export const FOOD_VIEWS = [
  "claim-food-open-long",
  "claim-food-last-call-long",
  "claim-food-on-the-way-long",
  "claim-food-long",
];
export const FOOD_SIZES = [...HD, UHD[0]];
/**
 * The views whose shot waits for no rail: none drawn, a claim in it, or a takeover over it; the
 * Hero layout's band shows its idle logo while the hero shows the run of show (#1439).
 */
export const RAIL_FREE = ["archived", "claim-rail", "claim-takeover", "dashboard-claim-full", RUN_OF_SHOW_VIEW, ...Object.keys(LONE_VIEWS)]; // prettier-ignore
/**
 * The built-ins besides the Pulse and Portrait, drawn landscape, the living layout's Busy and
 * Quiet among them (#1496): each shape held, so it plays whatever the stack's data would pick.
 */
export const LAYOUTS = ["dashboard", "hero", "split", "ambient", "busy", "quiet"];
/** The living layout's shapes on their side (#1496): held on a portrait screen, each draws its 9:16 variant. */
export const PORTRAIT_SHAPES = ["busy", "dashboard", "quiet"];
/** The default theme's other views of those layouts at 1080p: each view and its layout. */
export const DEFAULT_LAYOUT_VIEWS = [
  // The Dashboard's narrow hero held on the coming hours (handed.mjs, withComingHours).
  ["dashboard-coming-hours", "dashboard"],
  // The same with short names, which keep the line in its small box (#981).
  ["dashboard-coming-hours-short", "dashboard"],
  ["dashboard-showcase-small", "dashboard"],
  ["dashboard-waiting", "dashboard"],
  // The pool boxes with 3, 4 and 8 live widgets, and Playing now in each shape of box (#977).
  ...Object.keys(POOL_HANDS).map((view) => [view, "dashboard"]),
  // The Match called bar and a full Info that keeps the ticker, over the Dashboard (#983).
  ["dashboard-claim-overlay", "dashboard"],
  ["dashboard-claim-full", "dashboard"],
  // Each widget filling its box in the Pulse's hero and rail and in Dashboard boxes, with full
  // and sparse data (#980).
  ...FILL_VIEWS.filter(([view]) => view !== LATE_VIEW),
  // The tournament's window phases at the hero's size, on the Pulse and the Dashboard (#1089).
  ...TOURNEY_HERO_VIEWS,
  // The Hero layout's hero held on its run of show, the turn the pool deals it (#1439).
  [RUN_OF_SHOW_VIEW, "hero"],
  // The same with one item left, a short and a long title (#1613).
  ...Object.keys(LONE_VIEWS).map((view) => [view, "hero"]),
  ["ambient-takeover", "ambient"],
  ["ambient-online", "ambient"],
  ["ambient-showcase", "ambient"],
];
/** Each theme's views of a built-in layout at 1080p beyond the layouts: each view and its layout. */
export const themedLayoutViews = (theme) => [
  ["dashboard-showcase", "dashboard"],
  ["dashboard-chat", "dashboard"],
  // The header with chips due (#1107; pvb-shots.mjs, HEADER_HANDS), at 2K too (WIDE_VIEWS).
  ["header-chips-dashboard", "dashboard"],
  // Ambient on a slide's turn, and Synthwave's on the clock's (#1613; ambient-slide.mjs).
  ...ambientViews(theme),
  // Sheet 16's graphs (#987): each form and metric in a Dashboard box, the Pulse's hero and rail.
  ...(GRAPH_THEMES.includes(theme) ? GRAPH_VIEWS : []),
  // The redesign's frames for Playing now and the run of show (#1088), in the two themes the lead
  // holds them against.
  ...(FRAME_THEMES.includes(theme) ? FRAME_VIEWS : []),
  // The bot's late numbers, dimmed with "as of" (#1493, mockup 11 panel 1).
  ...(FRAME_THEMES.includes(theme) ? [[LATE_VIEW, "dashboard"]] : []),
  // The lead's plan-vs-build shots, one per frame (#1088, pvb-shots.mjs).
  ...(theme === PVB_THEME ? PVB_VIEWS : []),
];
// Level-up's 4K is the Pulse's and the frames' only: its other layouts set fixed sizes in rem.
export const landscapeOf = (theme) =>
  (theme === "level-up" ? HD : sizesOf(theme)).filter(([w, h]) => w > h);

/** What each view of #443 must show (sheets 10, 13 and 16), waited for before its shot. */
export const NEW_VIEWS = {
  photo: ".lanstage-widget__wall .lanstage-widget__tile:nth-child(5) img",
  "photo-pop": ".lanstage-widget__pop img",
  "ambient-online": ".lanstage-region--online .lanstage-widget__still",
  // A peak line it shows: the rush takes the online one's line (live-marks.css, #1497), so the
  // first peak in the box stays hidden with these counts (#1665; Playwright's :visible).
  "portrait-right-now": ".lanstage-region--right_now .lanstage-widget__peak:visible",
  // Mockups 12 and 16 (#851): the busy voice rooms, and chat on the graph, its busiest hour under
  // the scale's top (the peak itself is Right now's, #918).
  dashboard: ".lanstage-region--voice .lanstage-widget__row",
  "dashboard-chat":
    ".lanstage-region--online .lanstage-widget--activity_graph .lanstage-widget__point",
};

/** The surge's strip (sheet 15): before the tint, while it holds with its art, after it ended. */
export const SURGE_FRAMES = ["before", "during", "after"];
/** How long the strip's tint holds, and the stage's longest fade (stage.css). */
export const SURGE_MS = 12_000;
export const STAGE_FADE_MS = 3000;

export const nameOf = (theme, view, [w, h]) => `theming-${theme}-screen-${view}-${w}x${h}`;

const QHD = [2560, 1440];
/**
 * The header at 2560 × 1440 in every theme (#1102, #1107), each on its layout (the third item;
 * screens.mjs, layoutShot): without a chip above a chart as the Pulse hero's turn, and with two
 * chips due in the Dashboard's (pvb-shots.mjs, HEADER_HANDS). Synthwave keeps the lead's
 * plan-vs-build header at 2K too.
 */
const HEADER_WIDE = [["pulse-chart-hero", QHD, "pulse"], ["header-chips-dashboard", QHD, "dashboard"]]; // prettier-ignore
/** The graphs' Dashboard at 2K and the solo final's winner on a portrait screen, the book's (#1585). */
const CLEANUP_WIDE = [["dashboard-graphs", QHD, "dashboard"], [FINAL_WINNER_VIEW, HD[1], "pulse"]]; // prettier-ignore
/**
 * The views at 2K: the header's (HEADER_WIDE), and the tournament's lobby and live bracket in
 * Synthwave, where the PO saw the phase run past the header's and the ticker's side gutter (#1069).
 * Taken with their theme, or whenever a run names them (a change to what they draw), though 2K is
 * not one of a run's sizes.
 */
export const WIDE_VIEWS = {
  ...Object.fromEntries(THEMES.map((theme) => [theme, HEADER_WIDE])),
  // The emergency's fixed red at 1080p in the themes whose CSS grounds every box (#1333): a theme
  // rule outside the base layer once laid Terminal's surface over it, white on white under Paper.
  ...Object.fromEntries(["esports", "level-up", "terminal"].map((theme) => [theme, [...HEADER_WIDE, ["claim-hero-emergency", HD[0]]]])), // prettier-ignore
  // And the milestone's full screen and its box against their frames (#1240, r5-03; #1248, r5-04).
  // And the clean-up round's (#1585): the final stretch (r5-09c), a long game's name full screen,
  // a pizza rule in the band, at 1080p as the default theme's.
  synthwave: [["tourney-lobby", QHD], ["tourney-live", QHD], ...HEADER_WIDE, ...PVB_HOT_WIDE, ["pvb-header-chips", QHD, "dashboard"], ["milestone-full", HD[0]], ["milestone-party", HD[0]], ["milestone-full-game", HD[0]], ["milestone-game", HD[0]], ...CLEANUP_WIDE, ["tourney-last-call-final", HD[0]], ["milestone-full-long-name", HD[0]], ["food-band", HD[0]]], // prettier-ignore
  // The milestone's full screen and its box on the light theme (#1184, r5-03b; #1248).
  daylight: [...HEADER_WIDE, ["milestone-full", HD[0]], ["milestone-party", HD[0]]],
  // The clean-up round's views in the default theme besides its 1080p ones (#1585): the graphs'
  // Dashboard at 2K (the hour by day's weekdays and heading), and the solo final's winner portrait.
  default: [...HEADER_WIDE, ...CLEANUP_WIDE],
};
const WIDE = new Set(
  Object.entries(WIDE_VIEWS).flatMap(([theme, views]) =>
    views.map(([view, size]) => nameOf(theme, view, size)),
  ),
);

/**
 * The lead's plan-vs-build shots (pvb-shots.mjs, #1088), drawn only in Synthwave: taken in every
 * run of Synthwave, and in a run of the default theme whenever a change affects them, by name or
 * as a file that names no view, so a pull request shows the lead its frames without a full run.
 * The late numbers' Dashboard (#1493, mockup 11 panel 1) joins them: the lead holds it in Synthwave.
 */
/** The Pulse's attempt takes these frames over it too (screens.mjs, `pulse`). */
const OVER_PULSE = ["identify", "test-pattern", "offline"];
/** The Finnish pass's shots (finnish-views.mjs, #1606), the Pulse's frames over it among them. */
const FINNISH = FINNISH_VIEWS.flatMap(([theme, view, size]) =>
  (view === "pulse" ? ["pulse", ...OVER_PULSE] : [view]).map((v) =>
    finnishName(nameOf(theme, v, size)),
  ),
);
const FINNISH_SET = new Set(FINNISH);

const PVB = new Set([...PVB_VIEWS.map(([view]) => view), LATE_VIEW].map((view) => nameOf(PVB_THEME, view, HD[0]))); // prettier-ignore

/** The views a theme's pass takes while it is published, with their sizes: #787's strips, WIDE_VIEWS. */
export const themedViews = (theme) => [
  ...(LIVING_THEMES.includes(theme)
    ? HD.flatMap((size) => LIVING_STRIPS.map(({ view }) => [view, size]))
    : []),
  ...(WIDE_VIEWS[theme] ?? []),
];

/** Every PNG the views are drawn for, in the run's order; a run takes those `chosen` keeps. */
export function planned() {
  const out = [];
  for (const theme of THEMES) {
    for (const size of sizesOf(theme)) {
      for (const view of THEMED) if (!leanSkips(theme, view)) out.push(nameOf(theme, view, size));
      if (theme !== "default") continue;
      for (const view of UNTHEMED) out.push(nameOf(theme, view, size));
    }
    out.push(nameOf(theme, "coming-hours", HD[0]));
    for (const size of landscapeOf(theme))
      for (const view of LAYOUTS) if (!leanSkips(theme, view)) out.push(nameOf(theme, view, size));
    for (const view of PORTRAIT_SHAPES) out.push(nameOf(theme, view, HD[1]));
    for (const [view] of themedLayoutViews(theme)) out.push(nameOf(theme, view, HD[0]));
    for (const v of announceViews(theme))
      for (const size of v.sizes) out.push(nameOf(theme, v.view, size));
    for (const [view, size] of themedViews(theme)) {
      const strip = LIVING_STRIPS.find((s) => s.view === view);
      out.push(...(strip ? stripNames(nameOf(theme, view, size), strip.frames) : [nameOf(theme, view, size)])); // prettier-ignore
    }
  }
  for (const [view] of DEFAULT_LAYOUT_VIEWS) out.push(nameOf("default", view, HD[0]));
  for (const size of HD)
    for (const view of ["photo", "photo-pop", "rail-empty", ...CLAIMS])
      out.push(nameOf("default", view, size));
  for (const view of FOOD_VIEWS)
    for (const size of FOOD_SIZES) out.push(nameOf("default", view, size));
  out.push(nameOf("default", "entrance", HD[1]));
  for (const { view } of MOTION_VIEWS) out.push(...stripNames(nameOf("default", view, HD[0]), 4));
  out.push(nameOf("default", "pulse-one-screen", HD[0]));
  out.push(nameOf("default", "portrait-right-now", HD[1]));
  out.push(nameOf("default", "portrait-showcase", HD[1]));
  for (const { view, surge } of STAGE_VIEWS) {
    if (!surge) out.push(nameOf("default", view, HD[0]));
    else for (const f of SURGE_FRAMES) out.push(nameOf("default", `${view}-${f}`, HD[0]));
  }
  out.push(nameOf("default", "pulse-hero-art", HD[0]));
  for (const { view, frames } of DIRECTOR_STRIPS)
    out.push(...stripNames(nameOf("default", view, HD[0]), frames));
  for (const view of EXTRA_VIEWS) out.push(nameOf("default", view, HD[0]));
  out.push(...FINNISH);
  return out;
}

// A screen shot's name taken apart: `theming-<theme>-screen-<view>-<w>x<h>`, and a strip's frame
// after the size (director.mjs's `stripNames`).
const SHOT = /^(theming-.+?-screen-)(.+)-(\d+x\d+)(?:-f\d+)?$/;

/**
 * The view screens.mjs `attempt`s to take the shot `name`, by its own name: the Pulse's attempt
 * takes identify, the test pattern and offline; a strip's takes its frames; the surge's its three
 * stages. Any other name is its own attempt, a page's name too.
 */
export function attemptOf(name) {
  const m = SHOT.exec(name);
  if (!m) return name;
  let [, head, view, size] = m;
  // A Finnish shot's attempt is its English view's, in Finnish (finnish-shots.mjs).
  const fi = view.endsWith("-fi") ? "-fi" : "";
  if (fi) view = view.slice(0, -fi.length);
  if (OVER_PULSE.includes(view)) view = "pulse";
  const surge = STAGE_VIEWS.find(
    (v) => v.surge && SURGE_FRAMES.some((f) => view === `${v.view}-${f}`),
  );
  if (surge) view = surge.view;
  return `${head}${view}${fi}-${size}`;
}

/** A strip: frames of one view over time, `-f1…fN` or the surge's before, during and after. */
export const isStrip = (name) => /-f\d+$/.test(name) || attemptOf(name).includes("-stage-surge-");

/**
 * The book's 4K (docs/ci.md#tiers): one shot per layout, in the default theme. The Pulse's attempt
 * takes identify, the test pattern and offline with it; the Pulse in portrait is the Portrait.
 */
export const BOOK_4K = [
  ...["pulse", ...LAYOUTS].map((view) => nameOf("default", view, UHD[0])),
  nameOf("default", "pulse", UHD[1]),
];

const sizeOf = (name) => SHOT.exec(name)?.[3];
const themeOf = (name) => /^theming-(.+?)-screen-/.exec(name)?.[1];

/**
 * The screen shots a run takes, in the run's order (docs/ci.md#tiers): the views of `themes` at
 * 1920×1080, the strips only with `strips`; the book (`book`) adds portrait 1080×1920 and
 * BOOK_4K. `shots` narrows to the views that take those names; `part` [i, n] keeps the i-th of n
 * runs of the rest, cut in order where each holds about as much (a screens shard each). Whole
 * attempts always: a view that takes several shots is taken with all of them.
 */
export function chosen({
  themes = THEMES,
  strips = false,
  book = false,
  shots = null,
  part = null,
} = {}) {
  for (const t of themes) if (!THEMES.includes(t)) throw new Error(`unknown theme ${t}`);
  const all = planned();
  const sized = (n) =>
    sizeOf(n) === "1920x1080" ||
    (book && (sizeOf(n) === "1080x1920" || BOOK_4K.includes(attemptOf(n))));
  const keep = (n) => {
    // A portrait one only in the book: a pull request, the queue and the nightly run take no portrait.
    if (WIDE.has(n))
      return (themes.includes(themeOf(n)) || shots !== null) && (book || sizeOf(n) !== "1080x1920");
    // In Finnish whenever the default theme is drawn, Synthwave's too; the upright one in the book.
    if (FINNISH_SET.has(n))
      return (themes.includes("default") || shots !== null) && (book || sizeOf(n) !== "1080x1920");
    if (PVB.has(n)) return themes.includes(PVB_THEME) || shots !== null || themes.includes("default"); // prettier-ignore
    return themes.includes(themeOf(n)) && sized(n) && (strips || !isStrip(n));
  };
  let attempts = [...new Set(all.filter(keep).map(attemptOf))];
  if (shots) {
    const named = new Set(shots.map(attemptOf));
    attempts = attempts.filter((a) => named.has(a));
  }
  if (part) attempts = partOf(attempts, all, part);
  const taken = new Set(attempts);
  return all.filter((n) => taken.has(attemptOf(n)));
}

/**
 * The layout guard's themes for `part` [i, n] (its CI shards, #1093): the i-th of n runs of the
 * themes in order, each about as long, since every theme checks the same views. All without one.
 * `themes` (`--themes`) narrows that share; the cut stays the same. CI's nightly and manual runs
 * give no `--themes` and check every theme; a pull request's guard and fit shards get the themes
 * it touches and the two it always checks (demo-stack-plan.mjs `shardsFor`, #1531).
 */
export function guardThemes(part = null, themes = THEMES) {
  if (!part) return THEMES.filter((t) => themes.includes(t));
  const [i, n] = part;
  if (!(Number.isInteger(i) && Number.isInteger(n) && i >= 1 && i <= n))
    throw new Error(`bad part ${i}/${n}`);
  return THEMES.filter(
    (t, k) => Math.floor((k * n) / THEMES.length) === i - 1 && themes.includes(t),
  );
}

/**
 * The i-th (from 1) of n runs of `attempts`, cut in order by weight: a page opened and each PNG
 * it takes, which is most of a view's time (a strip's frames, the Pulse's four).
 */
function partOf(attempts, all, [i, n]) {
  if (!(Number.isInteger(i) && Number.isInteger(n) && i >= 1 && i <= n))
    throw new Error(`bad part ${i}/${n}`);
  const weight = new Map(attempts.map((a) => [a, 1]));
  for (const name of all) {
    const a = attemptOf(name);
    if (weight.has(a)) weight.set(a, weight.get(a) + 1);
  }
  const total = [...weight.values()].reduce((x, y) => x + y, 0);
  let before = 0;
  return attempts.filter((a) => {
    const w = weight.get(a);
    const at = Math.min(n - 1, Math.floor(((before + w / 2) / total) * n));
    before += w;
    return at === i - 1;
  });
}
