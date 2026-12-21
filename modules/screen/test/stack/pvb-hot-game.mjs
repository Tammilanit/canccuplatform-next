// The hot game's frames (#1265; round 6, the product owner's OK of 2026-12-18): the Main
// dashboard's Pulse in Synthwave with the hot game in the hero, Playing now in the rail with the
// hot game on top in gold, the run of show under it, and the frames' data. `r6-01`: the game has a
// large picture, the hero's ground and its banner's art; `r6-02`: only a small icon, so the
// screens' generated art is the ground and the icon stands at its real size beside the name. The
// art is the frames' own invented pictures (~/handover, frames-r6.mjs), as data the page may load.
// Taken at 1920 × 1080 and 2560 × 1440 (screen-views.mjs, WIDE_VIEWS).
import { CODE, withBoxes } from "./box-fill-shots.mjs";
import { runOfShow } from "./redesign-frames.mjs";
import { held } from "./redesign-shots.mjs";

const MIN = 60_000;
const svg = (body) => `data:image/svg+xml;base64,${Buffer.from(body).toString("base64")}`;

/** The frames' store "hero" picture, 1600 × 900 as drawn: dusk, a planet and a car on the road. */
const KEY_ART = svg(`<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice"><defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0b1236"/><stop offset=".45" stop-color="#3a2a78"/><stop offset=".72" stop-color="#e0674a"/><stop offset=".8" stop-color="#ffb35c"/></linearGradient><radialGradient id="p" cx=".38" cy=".35" r=".7"><stop offset="0" stop-color="#ffd9a8"/><stop offset=".6" stop-color="#d9775a"/><stop offset="1" stop-color="#5a2a5a"/></radialGradient><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7a3a3a"/><stop offset="1" stop-color="#1e0c1a"/></linearGradient></defs><rect width="1600" height="900" fill="url(#s)"/><circle cx="1230" cy="250" r="190" fill="url(#p)"/><ellipse cx="1230" cy="262" rx="330" ry="56" fill="none" stroke="#ffd9a8" stroke-opacity=".55" stroke-width="9" transform="rotate(-14 1230 262)"/><path d="M1180 70l-208 143M1320 150l-160 110M980 40l-120 83" stroke="#fff6e0" stroke-width="4" stroke-linecap="round" opacity=".7"/><path d="M0 640 120 560 180 575 260 470 300 470 360 600 520 610 610 520 660 520 720 640ZM900 640 1010 540 1060 545 1120 450 1170 452 1230 560 1380 565 1440 500 1500 505 1600 590 1600 640Z" fill="#4a1f3c"/><rect y="630" width="1600" height="270" fill="url(#g)"/><path d="M760 630h80l520 270H240Z" fill="#1e0c18"/><path d="M830 760l-20-60 40-34 60-6 50 42 50 6 10 52Z" fill="#160a18"/><circle cx="842" cy="822" r="30" fill="#0c050c"/><circle cx="1048" cy="822" r="30" fill="#0c050c"/><rect x="780" y="776" width="26" height="12" rx="3" fill="#ff3b3b"/></svg>`); // prettier-ignore

/** The game's small icon, a 128 px store icon: the car under a star in pixels. */
const ICON = svg(`<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 16 16" shape-rendering="crispEdges"><defs><linearGradient id="b" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3a2a78"/><stop offset="1" stop-color="#e0674a"/></linearGradient></defs><rect width="16" height="16" fill="url(#b)"/><rect y="12" width="16" height="4" fill="#5a2a3a"/><path d="M12 1h1v1h-1zM11 2h2v1h-2zM10 3h1v1h-1z" fill="#fff6e0"/><path d="M4 5h6v1H4zM3 6h1v1H3zM10 6h1v1h-1zM2 7h1v1H2zM11 7h2v1h-2zM1 8h14v3H1zM2 11h3v2H2zM10 11h3v2h-3z" fill="#1a0b22"/><path d="M4 6h6v1H4zM3 7h8v1H3z" fill="#ffd27a"/><path d="M2 9h2v1H2zM12 9h2v1h-2z" fill="#ff3b3b"/></svg>`); // prettier-ignore

/** The frames' surge: players in 3-minute steps over the last 30 minutes, since the eighth warm. */
const SPARK = [2, 3, 3, 2, 3, 3, 4, 6, 8, 9];
const PLAYERS = ["Juno", "Pike", "Orion", "Lyra", "Vega", "Talon", "Ember", "Rook", "Wren"];
const GAME = { id: "g_starfall", name: "Starfall Rally" };

const entry = (widget, view) => ({
  widget, template: null, embed: null, dwell_seconds: 3600, stale_after_seconds: null,
  view: { ...view, qr: null, stale: false, empty: false },
}); // prettier-ignore

const clock = (s, ms) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: s.tenant.time_zone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(ms); // prettier-ignore

/** The hot game as Screen hands it (src/compose/hot-game.ts), the frames' data. */
function hotGame(s, large) {
  const now = Date.now();
  const since = now - 10 * MIN;
  const top = Math.max(...SPARK);
  // The hold's bar a third drained, as drawn.
  const [from, until] = [now - 22_000, now + 38_000];
  return entry("hot_game", {
    game: { ...GAME, cover_url: large ? KEY_ART : null, ...(large ? { cover_width: 3840 } : {}), icon_url: ICON, icon_width: 128 }, // prettier-ignore
    players: 9,
    since: new Date(since).toISOString(),
    rise: { from: 3, by: 6, at: new Date(since).toISOString(), at_text: clock(s, since) },
    names: PLAYERS,
    bars: SPARK.map((players, i) => ({ players, level: Math.max(1, Math.round((players * 10) / top)), hot: i >= 7 })), // prettier-ignore
    follow: { url: `https://demo.example/games/${GAME.id}`, label: "Follow it", image_url: CODE },
    hold_until: new Date(until).toISOString(),
    drain: { at: new Date(until).toISOString(), end: new Date(2 * until - from).toISOString(), stage: "hold" }, // prettier-ignore
    ...(large ? { card_art: { url: KEY_ART, veil: 0.6, width: 3840 } } : {}),
  });
}

/** Playing now in the rail: the hot game on top in gold, then two games with no picture. */
function playing(large) {
  const games = [
    { game_id: GAME.id, name: GAME.name, players: 9, trend: "up", names: PLAYERS.slice(0, 4), hot: true, rise_by: 6, ...(large ? { art_url: KEY_ART, art_width: 3840 } : {}) }, // prettier-ignore
    { game_id: "g_quest", name: "Demo Quest", players: 5, trend: "up", names: ["Kestrel", "Vex", "Moth", "Sable", "Rain"] }, // prettier-ignore
    { game_id: "g_racer", name: "Demo Racer", players: 4, trend: "down", names: ["Talon", "Echo", "Rune", "Brine"] }, // prettier-ignore
  ];
  return entry("now_playing", { available: true, games, others: { players: 7, game_count: 4 } });
}

const hand = (view, large) =>
  withBoxes(view, {
    hero: { widget: (s) => hotGame(s, large) },
    rail: { widget: () => playing(large) },
    venue_rail: { widget: (s) => entry("agenda_now", runOfShow(s, 4)) },
  });

const VIEWS = { "pvb-r6-01-hot-game-large": true, "pvb-r6-02-hot-game-small-icon": false };

/**
 * r6-02 with its run of show on the Hours page (#1419): the page's narrowest box, 640 × 360, where
 * the stair's second row lay on the hours. The pages turn on the clock, so the shot waits for it.
 */
const HOURS = "pvb-r6-02-run-of-show-hours";
const HOURS_PAGE = ".lanstage-region--venue_rail > .lanstage-widget--agenda_timeline.lanstage-is-active"; // prettier-ignore

/** Each frame's view: its layout and its hand. */
export const PVB_HOT = {
  ...Object.fromEntries(
    Object.entries(VIEWS).map(([view, large]) => [view, ["pulse", hand(view, large)]]),
  ),
  [HOURS]: ["pulse", hand(HOURS, false)],
};

/** What each draws before its shot: the hero's bars and the rail's banners. */
export const PVB_HOT_DRAWN = Object.fromEntries(
  [...Object.keys(VIEWS), HOURS].map((view) => [view, ".lanstage-region--hero .lanstage-widget--hot_game .lanstage-widget__hot-bar ~ .lanstage-widget__hot-bar--hot"]), // prettier-ignore
);

/** What a view checks before its shot: the Hours page held. */
export const PVB_HOT_CHECKS = { [HOURS]: (page) => held(page, HOURS_PAGE) };

/** The views at 2560 × 1440 too (screen-views.mjs, WIDE_VIEWS), the frames' own size. */
export const PVB_HOT_WIDE = Object.keys(VIEWS).map((view) => [view, [2560, 1440], "pulse"]);
