// Every widget fills its box (#980), in the screen shots: the countdown, the hot game, the food
// box, Right now and Playing now each in the Pulse's hero and rail, Top games and the voice rooms
// in its rail (the hero plays only its features, #1088), and each in Dashboard boxes, with full data and with one or two rows (a box grown over its neighbour's
// cells too, the PO's one game in a 1280 × 450 box). Handed, as the demo stack has no bot for the
// statistics (handed.mjs); test/player-box-fill.browser.test.ts and player-box-sparse hold the
// same boxes to their bounds in Chromium, and the shot checks each box's height here once more.
import { GAME, SAMPLE } from "./handed.mjs";
import { playingGames } from "./playing-fixture.mjs";
import { FRAME_PULSE, runOfShow } from "./redesign-frames.mjs";
import { FILL_FACTS, drawnParts, emptiestBand, fillLimit } from "./clear.mjs";

const at = (column, row, columns, rows) => ({ column, row, columns, rows });
const from = (ms) => new Date(Date.now() + ms).toISOString();

/** A widget as the server hands it. */
const entry = (widget, view) => ({
  widget, template: null, embed: null, dwell_seconds: 3600, stale_after_seconds: null,
  view: { ...view, qr: null, stale: false, empty: false },
}); // prettier-ignore

/** A QR code's look: its three finders and a fixed scatter of modules, 21 × 21, on white. */
export const CODE = (() => {
  const on = (x, y) => {
    const finder = (fx, fy) => {
      const [dx, dy] = [x - fx, y - fy];
      if (dx < 0 || dy < 0 || dx > 6 || dy > 6) return null;
      const ring = Math.max(Math.abs(dx - 3), Math.abs(dy - 3));
      return ring !== 2;
    };
    return finder(0, 0) ?? finder(14, 0) ?? finder(0, 14) ?? (x * 7 + y * 13 + x * y) % 5 < 2;
  };
  const cells = [];
  for (let y = 0; y < 21; y++) for (let x = 0; x < 21; x++) if (on(x, y)) cells.push(`M${x + 2} ${y + 2}h1v1h-1z`);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 25 25" shape-rendering="crispEdges"><rect width="25" height="25" fill="#fff"/><path d="${cells.join("")}" fill="#000"/></svg>`;
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
})(); // prettier-ignore

/** Each widget's view with `rows` rows where it lists any, built when the view is handed. */
const WIDGETS = {
  countdown: () =>
    entry("countdown", {
      label: "Demo Game Cup, semis", target_at: from(3600_000 + 11_000), ends_text: "20:30",
      kind: "tournament", description: null, game: null, chip: null,
    }), // prettier-ignore
  hot_game: () => entry("hot_game", { game: GAME, players: 14, since: from(-60_000) }),
  food: (s) => {
    // The hub's own QR as the order's where the layout draws one (the Pulse's venue rail); the
    // Dashboard has none, so a code's picture of the same size.
    const hub = s.regions.flatMap((r) => r.widgets).find((w) => w.widget === "qr");
    const qr = hub?.view.image_url ?? CODE;
    const closes = from(11 * 60_000);
    return entry("food_status", {
      title: "Food", big_label: "Order closes at", big_text: "18:11", countdown_label: "Closes in",
      countdown_at: closes, state: "open", seq: 1, pizzeria_name: "Demo Pizzeria", target_at: closes,
      orders: [{ state: "open", seq: 1, pizzeria_name: "Demo Pizzeria", status_text: "Open · closes 18:11 · 9 pizzas", detail_text: "9 pizzas" }],
      join: { url: "https://demo.example/pizza/orders/o1", label: "Join the order", image_url: qr },
    }); // prettier-ignore
  },
  stats: () => entry("stats", SAMPLE.stats),
  // The Pulse's rail is four of the grid's twelve columns wide.
  run_of_show: (s) => entry("agenda_now", runOfShow(s, 4)),
  now_playing: (_s, rows = 5) =>
    entry("now_playing", {
      available: true,
      games: playingGames(rows),
    }),
  top_games: (_s, rows = 12) => {
    const games = SAMPLE.top_games.games.slice(0, rows);
    // A short list folds nothing into "Other games".
    const { others, ...rest } = SAMPLE.top_games;
    return entry("top_games", { ...rest, games, ...(rows < 12 ? {} : { others }) });
  },
  announcement: () =>
    entry("announcement", { title: "Dinner is served", body: "Café, until 19:15", level: "info" }),
  voice_rooms: (_s, rows = 4) => entry("voice_rooms", { rooms: SAMPLE.voice_rooms.rooms.slice(0, rows) }), // prettier-ignore
};
// The bot's boxes with late numbers (#1493, E1; mockup 11, panel 1): dimmed, "as of", no arrow
// and no tag.
for (const type of ["stats", "now_playing", "top_games", "voice_rooms"])
  WIDGETS[`${type}_late`] = (s, rows) => late(WIDGETS[type](s, rows));

/**
 * A handed entry as Screen sends it once the bot's last count is 2 minutes old (fresh.ts): no
 * arrows, tags or marks (#1497).
 */
function late(e) {
  const bare = (v) =>
    Array.isArray(v) ? v.map(bare)
      : v === null || typeof v !== "object" ? v
      : Object.fromEntries(Object.entries(v).filter(([k]) => !["trend", "move", "moved", "tag", "busy", "rush"].includes(k) && !k.endsWith("_trend")).map(([k, x]) => [k, bare(x)])); // prettier-ignore
  const as_of = new Date(Date.now() - 3 * 60_000).toISOString();
  return { ...e, stale_after_seconds: 120, view: { ...bare(e.view), stale: true, as_of, as_of_text: "as of 19:40" } }; // prettier-ignore
}

/** `widget` with `rows` rows in a box, at `area` if it is not the layout's own. */
const put = (widget, rows, area) => ({ widget, rows, area });
const GROWN = at(5, 2, 8, 5);

/**
 * Each view's boxes: the Pulse's hero and rail a widget each, every widget once in each; the
 * Dashboard's four boxes of no role, its hero and its rail.
 */
const BOXES = {
  "pulse-fill-countdown": { hero: put("countdown"), rail: put("hot_game") },
  "pulse-fill-hot-game": { hero: put("hot_game"), rail: put("food") },
  "pulse-fill-food": { hero: put("food"), rail: put("now_playing") },
  // Right now is a rail and Dashboard box, never a hero turn (#1105).
  "pulse-fill-stats": { hero: put("now_playing"), rail: put("stats") },
  "pulse-fill-playing": { hero: put("now_playing"), rail: put("top_games") },
  // Eight games in the hero: five banners and "+3 more games" (#1088, frame r2-10b).
  "pulse-fill-playing-8": { hero: put("now_playing", 8), rail: put("top_games") },
  // The hero plays only its features (widgets.md, Hero features): the plain lists fill the rail.
  "pulse-fill-top-games": { hero: put("food"), rail: put("top_games", 5) },
  "pulse-fill-voice": { hero: put("countdown"), rail: put("voice_rooms") },
  "pulse-sparse-playing": { hero: put("now_playing", 1), rail: put("top_games", 2) },
  "pulse-sparse-top-games": { hero: put("hot_game"), rail: put("top_games", 1) },
  "pulse-sparse-voice": { hero: put("now_playing", 2), rail: put("voice_rooms", 1) },
  "dashboard-fill": {
    hero: put("now_playing"), online: put("hot_game"), voice: put("food"),
    top_games: put("stats"), right_now: put("countdown"), rail: put("voice_rooms"),
  }, // prettier-ignore
  // The announcement in a box of no role (box-fill.css), beside the hero's and the rail's.
  "dashboard-fill-announcement": {
    hero: put("countdown"), online: put("announcement"), voice: put("voice_rooms"),
    top_games: put("top_games"), right_now: put("stats"), rail: put("hot_game"),
  }, // prettier-ignore
  "dashboard-fill-lists": {
    hero: put("countdown"), online: put("now_playing"), voice: put("voice_rooms"),
    top_games: put("top_games"), right_now: put("stats"), rail: put("hot_game"),
  }, // prettier-ignore
  // The player shows a widget in one box only (#977), so each list once a view. Online is grown
  // over Voice's cells, as the pool grows a box: the PO's one game in a 1280 × 450 box.
  "dashboard-sparse": {
    hero: put("countdown"), online: put("now_playing", 1, GROWN), top_games: put("top_games", 2),
    right_now: put("voice_rooms", 2), rail: put("hot_game"),
  }, // prettier-ignore
  // The bot gone quiet for 3 minutes (#1493): its four boxes keep their values, dimmed with "as of".
  "dashboard-late": {
    hero: put("countdown"), online: put("now_playing_late"), voice: put("voice_rooms_late"),
    top_games: put("top_games_late"), right_now: put("stats_late"), rail: put("hot_game"),
  }, // prettier-ignore
  "dashboard-sparse-rooms": {
    hero: put("food"), online: put("voice_rooms", 1, GROWN), top_games: put("now_playing", 2),
    right_now: put("top_games", 1), rail: put("countdown"),
  }, // prettier-ignore
};

export const FILL_VIEWS = Object.keys(BOXES).map((view) => [view, view.split("-")[0]]);
/** Shot in the default theme and in Synthwave, with the plan-vs-build shots (screen-views.mjs). */
export const LATE_VIEW = "dashboard-late";

/** The redesign's Pulse frames (frame-shots.mjs): Playing now in the hero, the run of show in the rail. */
const FRAME_BOXES = Object.fromEntries(
  Object.entries(FRAME_PULSE).map(([view, { games }]) => [view, { hero: put("now_playing", games), rail: put("run_of_show") }]), // prettier-ignore
);

/**
 * The server's state with the boxes of `view` each held on its one widget: a name in WIDGETS, or
 * a view handed whole (pvb-shots.mjs).
 */
export function withBoxes(view, boxes = BOXES[view]) {
  return (s) => {
    const placed = new Map(s.layout.regions.map((r) => [r.id, r]));
    const rail = s.regions.find((r) => r.id === "rail");
    if (rail === undefined || !Object.keys(boxes).every((id) => placed.has(id)))
      throw new Error(`the demo zone is not on ${view}'s layout`);
    const drawn = Object.entries(boxes).map(([id, { widget, rows, area }]) => ({
      ...rail, id, role: id === "hero" || id === "rail" ? id : null, area: area ?? placed.get(id).area,
      rotation: "sequence", idle: "logo", idle_view: null, claim: null,
      widgets: [typeof widget === "function" ? widget(s) : WIDGETS[widget](s, rows)], order: [0],
    })); // prettier-ignore
    // A grown box takes its neighbour's cells: Online's 8 × 5 leaves no Voice.
    const gone = boxes.online?.area === GROWN ? ["voice"] : [];
    const rest = s.regions.filter((r) => !(r.id in boxes) && !gone.includes(r.id));
    return { ...s, regions: [...rest, ...drawn] };
  };
}

export const FILL_HANDS = Object.fromEntries(FILL_VIEWS.map(([view]) => [view, withBoxes(view)]));
export const FRAME_HANDS = Object.fromEntries(Object.entries(FRAME_BOXES).map(([view, boxes]) => [view, withBoxes(view, boxes)])); // prettier-ignore

/** The widget's class where its name in WIDGETS is short. */
const CLASS = { food: "food_status", stats_late: "stats", now_playing_late: "now_playing", top_games_late: "top_games", voice_rooms_late: "voice_rooms" }; // prettier-ignore

/** What each view draws before its shot: each of its boxes' widget. */
export const FILL_DRAWN = Object.fromEntries(
  FILL_VIEWS.map(([view]) => [
    view,
    Object.keys(BOXES[view])
      .map(
        (id) =>
          `.lanstage-region--${id} > .lanstage-widget--${CLASS[BOXES[view][id].widget] ?? BOXES[view][id].widget}`,
      )
      .join(", "),
  ]),
);

/**
 * No box of the view leaves an empty band over its limit of its height (clear.mjs's rule for the
 * hero, fillLimit, here for every box the view hands).
 */
async function boxesFilled(page, view) {
  const ids = Object.keys(BOXES[view]);
  // Every box drawn, not only the first (FILL_DRAWN), and a tick for the fits to step the type.
  const drawn = FILL_DRAWN[view].split(", ");
  await page.waitForFunction((all) => all.every((sel) => document.querySelector(sel) !== null), drawn, { timeout: 30_000 }); // prettier-ignore
  await page.waitForTimeout(1000);
  // The hero's food box turns to "Join the order" every 8 s by the clock (food-views.ts, #1183):
  // a centred QR the fill rule does not hold, so a box is measured on its info view alone, its QR
  // faded out. The snapshot below tests that itself, so a turn after the wait can't slip in.
  const JOIN =
    '.lanstage-region[data-role="hero"] > .lanstage-widget--food_status > .lanstage-widget__join';
  const noJoin = (join) =>
    [...document.querySelectorAll(join)].every((e) => getComputedStyle(e).visibility === "hidden");
  let found = null;
  for (let tries = 0; found === null && tries < 3; tries++) {
    await page.waitForFunction(noJoin, JOIN, { timeout: 30_000 });
    found = await measureBoxes(page, ids, JOIN);
  }
  if (found === null) throw new Error(`${view}: the hero's food box never shows its info view`);
  for (const { id, panel, elements, fill } of found) {
    if (panel === null) throw new Error(`${view}: the box ${id} draws no widget`);
    const share = emptiestBand(panel, drawnParts(elements));
    if (share > fillLimit(fill))
      throw new Error(`${view}: the box ${id} leaves ${Math.round(share * 100)} % of its height empty in one band`); // prettier-ignore
  }
}

/** Each box's extent and drawn parts, or null when a hero food box shows its join view. */
function measureBoxes(page, ids, join) {
  return page.evaluate(
    ([ids, facts, join]) => {
      const joins = [...document.querySelectorAll(join)];
      if (joins.some((e) => getComputedStyle(e).visibility !== "hidden")) return null;
      const extent = (e) => {
        const r = e.getBoundingClientRect();
        return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
      };
      return ids.map((id) => {
        const box = document.querySelector(`.lanstage-region--${id} > .lanstage-widget`);
        if (box === null) return { id, panel: null, elements: [] };
        const elements = [...box.querySelectorAll("*")].map((e) => ({
          extent: extent(e),
          classes: [...e.classList],
          inArt: e.closest(".lanstage-widget__art") !== null,
          inFx: e.closest(".lanstage-fx-layer") !== null,
          hidden:
            getComputedStyle(e).visibility === "hidden" || getComputedStyle(e).display === "none",
          leaf: e.childElementCount === 0,
          text: [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim() !== ""),
          mask: getComputedStyle(e).maskImage,
        }));
        const layout = box.closest(".lanstage-layout");
        const fill = {
          list: box.matches(facts.lists),
          rows: box.querySelectorAll(facts.rows).length,
          numbers: box.matches(facts.numbers),
          portrait: layout !== null && layout.clientHeight > layout.clientWidth,
        };
        return { id, panel: extent(box), elements, fill };
      });
    },
    [ids, FILL_FACTS, join],
  );
}

export const FILL_CHECKS = Object.fromEntries(
  FILL_VIEWS.map(([view]) => [view, (page) => boxesFilled(page, view)]),
);
