// The lead's plan-vs-build shots (#1088, brief A): each of the redesign's frames
// (docs/design/screen-redesign/) drawn in Synthwave at 1920 × 1080 with the frame's layout, its
// boxes in their places and its demo data, so a shot is held against its frame as is. Named
// `pvb-<frame>`. Handed, as the demo stack has no bot: the Pulse's boxes as box-fill-shots.mjs
// places them, the Dashboard's as pool-shots.mjs does (the run of show in the column of the empty
// box stacked on it, frame 01c), the cascade's lists in the tournament lobby's "Still missing".
import { inBox, SAMPLE } from "./handed.mjs";
import { withBoxes as pulseBoxes } from "./box-fill-shots.mjs";
import { withTourney } from "./handed-tourney.mjs";
import { playingGames } from "./playing-fixture.mjs";
import { withBoxes as dashBoxes } from "./pool-shots.mjs";
import { FRAME_CHECKS, runOfShow } from "./redesign-frames.mjs";
import { REDESIGN_CHECKS, withChips } from "./redesign-shots.mjs";

/** The theme the frames are drawn in; the others follow once Synthwave matches. */
export const PVB_THEME = "synthwave";

const at = (column, row, columns, rows) => ({ column, row, columns, rows });

/** A widget as the server hands it. */
const entry = (widget, view) => ({
  widget, template: null, embed: null, dwell_seconds: 3600, stale_after_seconds: null,
  view: { ...view, qr: null, stale: false, empty: false },
}); // prettier-ignore

const playing = (n, counts) => () => entry("now_playing", { available: true, games: playingGames(n, counts) }); // prettier-ignore
const rail =
  (more = 0) =>
  (s) =>
    entry("agenda_now", runOfShow(s, 4, more));

/** Frame r2-10c's Top games: three games and the rest, the leader's art (game-art.ts) behind the box. */
const topGames = () =>
  entry("top_games", {
    ...SAMPLE.top_games,
    games: SAMPLE.top_games.games.slice(0, 3),
    others: { hours: 175 },
  });
const chat = (s, area) =>
  inBox(entry("activity_graph", { metric: "messages", label: "Chat · 24 h", peak: { count: 9, at: new Date().toISOString(), time_text: "22:30" } }), area); // prettier-ignore

/** The Dashboard of frames 01c and r2-10c: the run of show takes Voice's empty column. */
const dash = (hero) => [
  ["hero", "hero", at(1, 2, 4, 5), [hero]],
  ["online", null, at(5, 2, 4, 5), [chat]],
  ["top_games", null, at(1, 7, 4, 5), [topGames]],
  ["right_now", null, at(5, 7, 4, 5), ["stats"]],
  ["rail", "rail", at(9, 2, 4, 10), [rail(4)]],
];

/** Frame r2-10d's hero: the race to the final's standings, as a leaderboard. */
const race = () =>
  entry("leaderboard", {
    title: "Race to the final · Demo Game Cup",
    rows: ["Nova", "Player Five", "Kestrel", "Pike", "Juno", "Player Six", "Player Seven", "Player Eight"].map((name, i) => ({ rank: i + 1, name, points: [16, 14, 13, 12, 11, 10, 8, 6][i], is_finalist: i < 4 })), // prettier-ignore
  }); // prettier-ignore

/** The names of the cascade frame's lists (r2-01-rules-b), the 32-character nick among them. */
const NICKS = ["Nova", "Kestrel", "Juno", "Pike", "Vega", "Orion", "Lyra", "Talon", "Ember", "Sable", "Rook", "Wren", "Moth", "Quill", "Brine", "Cinder", "Drift", "Echo", "Flint", "Gale", "Bolt", "Kite", "Nyx", "Ash", "ThisNickIsExactlyThirtyTwoChars!"]; // prettier-ignore
/** Short nicks past the frame's own, as its 60 and 90 are: a syllable and an ending each. */
const MORE = ["Ka", "Ro", "Mi", "Ze", "Lu", "Ty", "No", "Va", "Si", "Bo"].flatMap((a) => ["rx", "n", "lo", "ve", "sh", "ko", "ra"].map((b) => a + b)); // prettier-ignore
const missing = (n) => [...NICKS, ...MORE].slice(0, n).map((name) => ({ name }));
const lobby = (n) =>
  withTourney("tourney-lobby", (own) => ({ ...own, here: { count: 20, of: 20 + n }, waiting: { count: n }, missing: missing(n) }), "lobby"); // prettier-ignore
const CASCADE = [12, 24, 60, 90];

/** Each view: its layout and what it is handed. */
const PVB = {
  "pvb-r3-10a-pulse-5-games": ["pulse", pulseBoxes("pvb-r3-10a", { hero: { widget: playing(5) }, rail: { widget: rail() } })], // prettier-ignore
  "pvb-10b-pulse-run-of-show-hours": ["pulse", pulseBoxes("pvb-10b", { hero: { widget: playing(2, [4, 3]) }, rail: { widget: rail() } })], // prettier-ignore
  "pvb-r2-10b-pulse-8-games": ["pulse", pulseBoxes("pvb-r2-10b", { hero: { widget: playing(8) }, rail: { widget: rail() } })], // prettier-ignore
  "pvb-r2-10d-pulse-rail-8-games": ["pulse", (s) => withChips(pulseBoxes("pvb-r2-10d", { hero: { widget: race }, rail: { widget: playing(8) } })(s))], // prettier-ignore
  "pvb-r2-10c-dash-small-8-games": ["dashboard", (s) => dashBoxes(s, dash(playing(8)), 8)],
  "pvb-01c-dash-merge": ["dashboard", (s) => dashBoxes(s, dash(playing(2)), 2)],
  "pvb-header-chips": ["dashboard", (s) => withChips(dashBoxes(s, dash(playing(2)), 2))],
  ...Object.fromEntries(CASCADE.map((n) => [`pvb-r2-01-rules-b-fit-cascade-${String(n)}`, ["pulse", lobby(n)]])), // prettier-ignore
};

export const PVB_VIEWS = Object.entries(PVB).map(([view, [layout]]) => [view, layout]);
export const PVB_HANDS = Object.fromEntries(Object.entries(PVB).map(([view, [, hand]]) => [view, hand])); // prettier-ignore
/** The cascade's lobby is a takeover: no rail to wait for (screens.mjs, RAIL_HELD). */
export const PVB_RAIL_HELD = CASCADE.map((n) => `pvb-r2-01-rules-b-fit-cascade-${String(n)}`);

const ROWS = ".canccu-widget--now_playing .canccu-widget__row";
/** What each view draws before its shot. */
export const PVB_DRAWN = {
  ...Object.fromEntries(PVB_VIEWS.map(([view]) => [view, ROWS])),
  ...Object.fromEntries(PVB_RAIL_HELD.map((view) => [view, ".canccu-region--_full .canccu-widget__tourney--lobby"])), // prettier-ignore
  "pvb-r2-10d-pulse-rail-8-games": ".canccu-region--rail .canccu-widget--now_playing .canccu-widget__row",
}; // prettier-ignore

/**
 * The cascade's rule 7 in the lobby's panel: no name cut but the one the engine ends in "…" at
 * the floor (`data-fit-clip`), and no row past the panel's foot.
 */
async function cascadeFits(page) {
  const sel = ".canccu-region--_full .canccu-widget__tourney-panel";
  await page.waitForSelector(`${sel}[data-fit-stage]:not([data-fit-stage="measure"])`, { timeout: 30_000 }); // prettier-ignore
  const cut = await page.$eval(sel, (panel) => {
    const foot = panel.getBoundingClientRect().bottom;
    return [...panel.querySelectorAll(".canccu-widget__row")]
      .filter((r) => r.getClientRects().length > 0)
      .filter((r) => {
        const n = r.querySelector(".canccu-widget__name");
        const wide = n !== null && !n.hasAttribute("data-fit-clip") && n.scrollWidth > n.clientWidth + 1; // prettier-ignore
        return wide || r.getBoundingClientRect().bottom > foot + 1;
      })
      .map((r) => r.textContent);
  });
  if (cut.length > 0) throw new Error(`the panel cuts ${cut.join(", ")}`);
  // "…" is for the one nick too wide at the floor; more mean the columns were set too tight.
  const dots = await page.$$eval(`${sel} .canccu-widget__name[data-fit-clip]`, (names) => names.filter((n) => n.getClientRects().length > 0).map((n) => n.textContent)); // prettier-ignore
  if (dots.length > 1) throw new Error(`the panel ends ${dots.join(", ")} in "…"`);
}

/** What each view checks before its shot: the run of show's page, the chips, the cascade. */
export const PVB_CHECKS = {
  "pvb-r3-10a-pulse-5-games": FRAME_CHECKS["frame-r3-10a"],
  "pvb-10b-pulse-run-of-show-hours": FRAME_CHECKS["frame-10b"],
  "pvb-r2-10b-pulse-8-games": FRAME_CHECKS["frame-r2-10b"],
  "pvb-r2-10c-dash-small-8-games": REDESIGN_CHECKS["dashboard-run-of-show-next"],
  "pvb-01c-dash-merge": REDESIGN_CHECKS["dashboard-run-of-show-next"],
  "pvb-header-chips": REDESIGN_CHECKS["dashboard-header-chips"],
  ...Object.fromEntries(PVB_RAIL_HELD.map((view) => [view, cascadeFits])),
};
