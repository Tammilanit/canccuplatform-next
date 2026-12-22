// The layout guard's CI run (#1007, docs/ci.md#tiers, group `guard`; the fit sweep, group `fit`):
// every shipped theme on the Dashboard's fixtures at 1920×1080 and 2560×1440, the portrait
// layout's at 1080×1920 and the living layout's held shapes (#1496), each checked by packages/ui's
// layoutProblems in the page. No PNG: only the checks, so the run stays cheap. A failure names
// the theme, the size, the view and the element.
import { layoutProblems, screenStill } from "../../../../packages/ui/src/layout-guard.ts";
import { axisProblems, headerProblems } from "../../../../packages/ui/src/layout-guard-lines.ts";
import { withComingHours } from "./coming-hours.mjs";
import { drawnWhole } from "./dashboard.mjs";
import { publishTheme, saveZone, seedScreens } from "./fixture.mjs";
import { GRAPH_DRAWN, GRAPH_HANDS } from "./graph-shots.mjs";
import {
  CLAIM_OF,
  DASHBOARD_HANDS,
  claim,
  holdStream,
  withShapeStats,
  withStats,
} from "./handed.mjs";
import { OVERLAY_HANDS } from "./overlay-shots.mjs";
import { POOL_DRAWN, POOL_HANDS } from "./pool-shots.mjs";
import { handStates, screenPages } from "./screen-pages.mjs";
import { THEMES } from "./screen-views.mjs";
import { layout } from "./screen-waits.mjs";
import { storiesOff } from "./stories.mjs";
import { coveringOf, expectedOf, unneeded } from "./guard-expected.mjs";
import { quarantined } from "./quarantine.mjs";
import { fitViews, presetView } from "./fit-sweep.mjs";
import {
  laterPageProblems,
  onPage,
  pagedBoxes,
  shiftPage,
  shiftableClock,
  unshift,
} from "./guard-pages.mjs";
import { PVB_DRAWN, PVB_HANDS } from "./pvb-shots.mjs";
import { chipsDrawn } from "./redesign-shots.mjs";

const LANDSCAPE = [
  [1920, 1080],
  [2560, 1440],
];
const PORTRAIT = [1080, 1920];

/** A claim of mockup 04 in the state `s`, as screens.mjs hands it. */
const claimed = (view) => (s) => {
  const [role, placed] = CLAIM_OF[view];
  return { ...s, regions: s.regions.map((r) => (r.role === role ? { ...r, claim: placed } : r)) };
};

/**
 * Playing now (in Right now's box) and Top games with a long first name, as real games have
 * ("World of Warcraft: F", cut with no "…", #1006, #1023).
 */
const LONG = "Demo Quest: The Long Winter Campaign";
const longNames = (s) => {
  const named = POOL_HANDS["dashboard-playing-5-box"](s);
  const long = (w) =>
    Array.isArray(w.view?.games)
      ? { ...w, view: { ...w.view, games: w.view.games.map((g, i) => (i === 0 ? { ...g, name: LONG } : g)) } }
      : w; // prettier-ignore
  return { ...named, regions: named.regions.map((r) => ({ ...r, widgets: r.widgets.map(long) })) };
};

/**
 * The lead's paired screen of #1023 (Synthwave at 2560 × 1440) on the Dashboard's eight-widget
 * pool: Top games' first name long, and an Info in the rail whose heading takes three lines in a
 * wide face, its line on the ticker.
 */
const INFO = { title: "Tournament: group stage at 17:00", body: "Teams to the stage desk to check in.", level: "info", icon: "clock" }; // prettier-ignore
const live = (s) => {
  const pooled = POOL_HANDS["dashboard-pool-8"](s);
  const long = (w) =>
    w.widget === "top_games"
      ? { ...w, view: { ...w.view, games: w.view.games.map((g, i) => (i === 0 ? { ...g, name: LONG } : g)) } }
      : w; // prettier-ignore
  const info = (r) => (r.role === "rail" ? { claim: claim("rail", "announcement", INFO) } : {});
  return { ...pooled, regions: pooled.regions.map((r) => ({ ...r, widgets: r.widgets.map(long), ...info(r) })) }; // prettier-ignore
};

/**
 * The views, each with what it is handed and what it draws before it is checked: the Dashboard's
 * pool with 3, 4 and 8 live widgets, Playing now with 5 and 8 games in each shape of box, the
 * coming hours, the graphs and the claims; in portrait, where the Dashboard is not drawn, the same
 * content in the portrait layout.
 */
const DASHBOARD = [
  // The header's chips: in a theme whose chip may not fit, its none counts as drawn (#1161).
  ...Object.keys(POOL_HANDS).map((view) => [view, POOL_HANDS[view], view === "dashboard-header-chips" ? chipsDrawn : POOL_DRAWN[view]]), // prettier-ignore
  ["dashboard-coming-hours", (s) => withComingHours(withStats(s)), ".lanstage-widget--agenda_timeline"],
  ["dashboard-coming-hours-short", (s) => withComingHours(withStats(s), true), ".lanstage-widget--agenda_timeline"],
  ["dashboard-long-names", longNames, ".lanstage-widget--now_playing .lanstage-widget__row"],
  ["dashboard-live", live, ".lanstage-region--rail .lanstage-widget--announcement"],
  ["dashboard-graphs", GRAPH_HANDS["dashboard-graphs"], GRAPH_DRAWN["dashboard-graphs"]],
  ...Object.entries(OVERLAY_HANDS).map(([view, hands]) => [view, hands, null]),
  ["dashboard-claim-rail", (s) => claimed("claim-rail")(withStats(s)), null],
  // A hero claim on the Dashboard grows the hero beside two boxes (src/compose/showcase.ts).
  ["dashboard-showcase", DASHBOARD_HANDS["dashboard-showcase"], ".lanstage-region--hero > .lanstage-widget.lanstage-is-claim"],
]; // prettier-ignore
const PORTRAIT_VIEWS = [
  ["portrait", (s) => s, ".lanstage-region--rail .lanstage-widget"],
  ["portrait-coming-hours", withComingHours, ".lanstage-widget--agenda_timeline"],
  ["portrait-graphs", GRAPH_HANDS["pulse-graphs"], GRAPH_DRAWN["pulse-graphs"]],
  ...["claim-rail", "claim-hero", "claim-overlay", "claim-takeover"].map((view) => [`portrait-${view}`, claimed(view), null]),
]; // prettier-ignore

// The Pulse with a chart as the hero's turn (#1102): its foot under the hours, every theme.
const PULSE_VIEWS = [["pulse-chart-hero", GRAPH_HANDS["pulse-chart-hero"], GRAPH_DRAWN["pulse-chart-hero"]]]; // prettier-ignore

/**
 * The living layout's shapes held (#1496), each with its statistics as the bot would send them:
 * Busy and Quiet at both landscape sizes, and the three 9:16 shapes, which a held shape draws on a
 * portrait screen. One big and Six boxes landscape are the Pulse and the Dashboard above.
 */
const shapeView = (drawnId) => [[`shape-${drawnId}`, withShapeStats, `.lanstage-layout--${drawnId} .lanstage-region--rail .lanstage-widget`]]; // prettier-ignore
const SHAPE_PASSES = [
  ...LANDSCAPE.flatMap((size) => ["busy", "quiet"].map((id) => ({ size, layout: id, views: shapeView(id) }))), // prettier-ignore
  ...["busy", "dashboard", "quiet"].map((id) => ({ size: PORTRAIT, layout: id, views: shapeView(`${id}_portrait`) })), // prettier-ignore
];

export const GUARD_SIZES = [...LANDSCAPE, PORTRAIT];
/** A view's `drawn`: a selector, or one per theme. */
const drawnIn = (drawn, theme) => (typeof drawn === "function" ? drawn(theme) : drawn);
/** What the guard waits for before it checks the Dashboard's `view` in `theme`. */
export const guardDrawn = (view, theme) => drawnIn(DASHBOARD.find(([v]) => v === view)?.[2], theme);
/**
 * The fit sweep (fit-sweep.mjs, #1088), the group `fit` on a shard of its own (with the guard's
 * checks in one shard it ran past the shard's 25 minutes): the default theme takes every view of
 * it, each other preset its one view, on the Dashboard's eight boxes all drawn, at both landscape
 * sizes; and the default theme the Pulse's pass too.
 */
const POOL_8 = POOL_HANDS["dashboard-pool-8"];
const sweptIn = (theme) =>
  theme === "default" ? fitViews("dashboard", POOL_8) : [presetView(POOL_8)];
/**
 * The cascade's lobby with 60 and 90 names (the lead's plan-vs-build check): four columns of "L…"
 * passed the guard, which now fails a list with more than one name ending in "…".
 */
const LOBBY = [60, 90].map((n) => {
  const view = `pvb-r2-01-rules-b-fit-cascade-${String(n)}`;
  return [`pulse-lobby-${String(n)}`, PVB_HANDS[view], PVB_DRAWN[view]];
});
const PULSE_SWEEP = { theme: "default", views: [...fitViews("pulse"), ...LOBBY] };

/** A theme's passes, each a size on one layout with its views: the guard's, or the sweep's. */
const passesOf = (theme, sweep) =>
  sweep
    ? [
        ...LANDSCAPE.map((size) => ({ size, layout: "dashboard", views: sweptIn(theme) })),
        ...(theme === PULSE_SWEEP.theme ? LANDSCAPE.map((size) => ({ size, layout: null, views: PULSE_SWEEP.views })) : []), // prettier-ignore
      ]
    : [
        ...GUARD_SIZES.map((size) => {
          const portrait = size[1] > size[0];
          return { size, layout: portrait ? null : "dashboard", views: portrait ? PORTRAIT_VIEWS : DASHBOARD }; // prettier-ignore
        }),
        ...LANDSCAPE.map((size) => ({ size, layout: null, views: PULSE_VIEWS })),
        ...SHAPE_PASSES,
      ];

/** Every check of the run (`sweep`: the group `fit`'s), by name, for the dry run. */
export const guardListed = (themes = THEMES, sweep = false) =>
  themes.flatMap((theme) =>
    passesOf(theme, sweep).flatMap(({ size, views }) =>
      views.map(([view]) => `  guard ${theme} ${size.join("×")} ${view}`),
    ),
  );

/** A view drawn whole, its fonts in, nothing mid-turn. */
async function still(page, drawn) {
  if (drawn) await page.waitForSelector(drawn, { timeout: 30_000 });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(800);
  await page.waitForFunction(drawnWhole, undefined, { timeout: 20_000, polling: 250 });
  // A theme's entrance (Arcade's cards) moves a box after its turn: judged once it has ended.
  await page.waitForFunction(screenStill, undefined, { timeout: 20_000, polling: 250 });
}

/** A page just turned, drawn: nothing mid-turn. */
const settled = (page) => page.waitForFunction(screenStill, undefined, { timeout: 20_000, polling: 250 }); // prettier-ignore

/**
 * The run: each theme published, then each size on one page of the main zone's screen, which is
 * handed each view in turn. `report(theme, size, view, problems)` gets every view's problems.
 */
export async function guardRun({
  browser,
  demo,
  at,
  cookieOn,
  fail,
  ok,
  themes = THEMES,
  sweep = false,
}) {
  const back = [await storiesOff(demo)];
  let device;
  const { open, attempt } = screenPages({ browser, cookieOn, fail });
  const seen = new Set();
  const unjudged = new Set();
  try {
    back.push(await seedScreens(demo, Date.now(), { portrait: true }));
    device = await demo.pair("Layout guard", "main");
    for (const theme of themes) {
      await publishTheme(demo, theme);
      for (const { size, layout: layoutId, views } of passesOf(theme, sweep)) {
        await saveZone(demo, "main", { layout_id: layoutId });
        const judged = new Set();
        await attempt(`guard ${theme} ${size.join("×")}`, async () => {
          const { page, close } = await open(size, device.cookie);
          await page.addInitScript(shiftableClock);
          // The server picks the layout of the orientation the heartbeat reports: played first as
          // it is, then handed each view.
          await page.goto(at("/screen/"));
          await layout(page, size);
          await holdStream(page);
          let hand = (s) => s;
          const { unhanded } = await handStates(page, close, (s) => hand(s));
          for (const [view, make, drawn] of views) {
            const name = `${theme} ${size.join("×")} ${view}`;
            const skip = quarantined(`guard ${name}`);
            if (skip) {
              console.log(skip);
              continue;
            }
            hand = make;
            try {
              await Promise.race([
                (async () => {
                  await page.goto(at("/screen/"));
                  await layout(page, size);
                  await still(page, drawnIn(drawn, theme));
                })(),
                unhanded,
              ]);
              // The boxes' rules, then the feet, axes and header line (layout-guard-lines.ts).
              const checks = async () => [
                ...(await page.evaluate(layoutProblems)),
                ...(await page.evaluate(axisProblems)),
                ...(await page.evaluate(headerProblems)),
              ];
              const shown = await page.evaluate(pagedBoxes);
              const first = (await checks()).map((p) => onPage(p, shown));
              // Then each paged list's later pages (guard-pages.mjs, #1204), and the clock back.
              const later = await laterPageProblems(page, first, { turn: shiftPage, settle: settled, check: checks }); // prettier-ignore
              await unshift(page);
              const problems = [...first, ...later];
              const { open: left, hit } = expectedOf(theme, size, view, problems);
              for (const e of hit) seen.add(e);
              judged.add(view);
              if (left.length === 0) ok(`guard ${name}`);
              else
                fail(`guard ${name}: ${left.length} problems\n      ${left.slice(0, 6).map((p) => `${p.check}: ${p.box} ${p.element}: ${p.detail}`).join("\n      ")}`); // prettier-ignore
            } catch (err) {
              fail(`guard ${name}: ${String(err?.message ?? err).split("\n")[0]}`);
            }
          }
          await close();
        });
        // A view the pass never judged (its page did not open, it threw, or it was skipped) may
        // need its entries still: they are not named for removal.
        for (const [view] of views)
          if (!judged.has(view)) for (const e of coveringOf(theme, size, view)) unjudged.add(e);
      }
    }
    // A failure expected until its issue merges, which no view of its theme showed: the entry goes.
    // The sweep draws other views, so only the guard's own run judges the entries.
    for (const e of sweep ? [] : unneeded(themes, seen, unjudged))
      fail(`guard: expected to fail until ${e.issue}, but passed: drop the entry ${e.theme} ${e.check}`); // prettier-ignore
  } finally {
    await saveZone(demo, "main", { layout_id: "pulse" }).catch(() => undefined);
    if (device) await demo.revoke(device.id).catch(() => undefined);
    for (const step of back.reverse()) await step();
  }
}
