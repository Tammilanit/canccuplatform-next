// The lead's plan-vs-build shots (#1088, brief A): each of the redesign's frames
// (docs/design/screen-redesign/) drawn in Synthwave at 1920 × 1080 with the frame's layout, its
// boxes in their places and its demo data, so a shot is held against its frame as is. Named
// `pvb-<frame>`. Handed, as the demo stack has no bot: the Pulse's boxes as box-fill-shots.mjs
// places them, the Dashboard's as pool-shots.mjs does (the run of show in the column of the empty
// box stacked on it, frame 01c), the cascade's lists in the tournament lobby's "Still missing";
// the tournament's window frames (#1089) as pvb-tourney.mjs hands them; the milestone's full
// screen (#1247, r5-03) and its box (#1248, r5-04: the Pulse's rail, Playing now in the hero) as
// handed-pops.mjs hands them, with the frames' counts and times.
import { inBox, SAMPLE } from "./handed.mjs";
import { POP_DRAWN, withPops } from "./handed-pops.mjs";
import { withBoxes as pulseBoxes } from "./box-fill-shots.mjs";
import { lobbyMissing, withTourney } from "./handed-tourney.mjs";
import { playingGames } from "./playing-fixture.mjs";
import { withBoxes as dashBoxes } from "./pool-shots.mjs";
import { PVB_TOURNEY, PVB_TOURNEY_CHECKS, PVB_TOURNEY_DRAWN } from "./pvb-tourney.mjs";
import { PVB_REVEAL, PVB_REVEAL_CHECKS, PVB_REVEAL_DRAWN } from "./pvb-reveal.mjs";
import { FRAME_CHECKS, runOfShow } from "./redesign-frames.mjs";
import { REDESIGN_CHECKS, withChips } from "./redesign-shots.mjs";
import { PVB_HOT, PVB_HOT_CHECKS, PVB_HOT_DRAWN } from "./pvb-hot-game.mjs";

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

const lobby = (n) => withTourney("tourney-lobby", lobbyMissing(n), "lobby");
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
  ...PVB_TOURNEY,
  ...PVB_REVEAL,
  // The hot game in the hero (#1265, r6-01, r6-02).
  ...PVB_HOT,
  "pvb-r5-03-milestone-full": ["pulse", withPops("pvb-r5-03-milestone-full")],
  "pvb-r5-04-milestone-box": ["pulse", (s) => withPops("pvb-r5-04-milestone-box")(pulseBoxes("pvb-r5-04", { hero: { widget: playing(3, [5, 4, 2]) } })(s))], // prettier-ignore
};

export const PVB_VIEWS = Object.entries(PVB).map(([view, [layout]]) => [view, layout]);
export const PVB_HANDS = Object.fromEntries(Object.entries(PVB).map(([view, [, hand]]) => [view, hand])); // prettier-ignore
/**
 * The cascade's lobby, the window's frames and the milestone are takeovers: no rail to wait for
 * (screens.mjs, RAIL_HELD); the window's takeover (r2-01a) holds the rail with an announcement.
 */
export const PVB_RAIL_HELD = [...CASCADE.map((n) => `pvb-r2-01-rules-b-fit-cascade-${String(n)}`), ...Object.keys(PVB_TOURNEY), ...Object.keys(PVB_REVEAL), "pvb-r5-03-milestone-full", "pvb-r5-04-milestone-box"]; // prettier-ignore

/**
 * The header with two chips due at 2K in every theme (screen-views.mjs, WIDE_VIEWS; #1107): the
 * frame's Dashboard with two players a game, as Playing now's "+N" reads under 3:1 in Esports'
 * and Arcade's accent, which is not the header's to show.
 */
export const HEADER_HANDS = {
  "header-chips-dashboard": (s) => withChips(dashBoxes(s, dash(playing(2, [2, 2])), 2)),
};

const ROWS = ".lanstage-widget--now_playing .lanstage-widget__row";
/** What each view draws before its shot. */
export const PVB_DRAWN = {
  ...Object.fromEntries([...PVB_VIEWS, ...Object.keys(HEADER_HANDS).map((v) => [v])].map(([view]) => [view, ROWS])), // prettier-ignore
  ...Object.fromEntries(PVB_RAIL_HELD.map((view) => [view, ".lanstage-region--_full .lanstage-widget__tourney--lobby"])), // prettier-ignore
  ...PVB_TOURNEY_DRAWN,
  ...PVB_REVEAL_DRAWN,
  ...PVB_HOT_DRAWN,
  "pvb-r2-10d-pulse-rail-8-games": ".lanstage-region--rail .lanstage-widget--now_playing .lanstage-widget__row",
  "pvb-r5-03-milestone-full": POP_DRAWN["milestone-full"],
  "pvb-r5-04-milestone-box": `.lanstage-layout:has(${ROWS}) ${POP_DRAWN["milestone-party"]}`,
}; // prettier-ignore

/**
 * The cascade's rule 7 in the lobby's panel: no name cut but the one the engine ends in "…" at
 * the floor (`data-fit-clip`), and no row past the panel's foot.
 */
async function cascadeFits(page) {
  const sel = ".lanstage-region--_full .lanstage-widget__tourney-panel";
  await page.waitForSelector(`${sel}[data-fit-stage]:not([data-fit-stage="measure"])`, { timeout: 30_000 }); // prettier-ignore
  const cut = await page.$eval(sel, (panel) => {
    const foot = panel.getBoundingClientRect().bottom;
    return [...panel.querySelectorAll(".lanstage-widget__row")]
      .filter((r) => r.getClientRects().length > 0)
      .filter((r) => {
        const n = r.querySelector(".lanstage-widget__name");
        const wide = n !== null && !n.hasAttribute("data-fit-clip") && n.scrollWidth > n.clientWidth + 1; // prettier-ignore
        return wide || r.getBoundingClientRect().bottom > foot + 1;
      })
      .map((r) => r.textContent);
  });
  if (cut.length > 0) throw new Error(`the panel cuts ${cut.join(", ")}`);
  // "…" is for the one nick too wide at the floor; more mean the columns were set too tight.
  const dots = await page.$$eval(`${sel} .lanstage-widget__name[data-fit-clip]`, (names) => names.filter((n) => n.getClientRects().length > 0).map((n) => n.textContent)); // prettier-ignore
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
  "header-chips-dashboard": REDESIGN_CHECKS["dashboard-header-chips"],
  ...Object.fromEntries(CASCADE.map((n) => [`pvb-r2-01-rules-b-fit-cascade-${String(n)}`, cascadeFits])), // prettier-ignore
  ...PVB_TOURNEY_CHECKS,
  ...PVB_REVEAL_CHECKS,
  ...PVB_HOT_CHECKS,
  // The lobby's list fits by the cascade: one nick too wide at the floor may end in "…".
  "pvb-tourney-r2-03a-lobby-12": cascadeFits,
  "pvb-tourney-r2-03c-lobby-60": cascadeFits,
};
