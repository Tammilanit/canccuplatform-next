// The states the screen shots hand the page instead of the server's (screens.mjs, `handed`): the
// views the demo stack cannot reach by itself, a claim from Moments, a photo beside the countdown,
// a gap in the run of show, a Dashboard with statistics and its showcase. Each changes the server's real state, so the
// frame around it is the real one.
import { graphOf } from "../../src/compose/graph.ts";
import { unitsOf, withComingHours } from "./coming-hours.mjs";

const ago = (ms) => new Date(Date.now() - ms).toISOString();
export const claim = (role, template, content) => ({
  override_id: `ov_${role}`,
  hidden: false,
  role,
  rank: role === "full" ? 100 : 80,
  template,
  content,
  steps: null,
  sound: null,
  on_end: "resume",
  starts_at: ago(1000),
  ends_at: null,
  expires_at: null,
});
// The photos drawn here: the page takes data: images (src/tree.ts).
const picture = (a, b) =>
  `data:image/svg+xml;base64,${Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 120"><defs><linearGradient id="g" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="160" height="120" fill="url(#g)"/><circle cx="80" cy="52" r="22" fill="#fff" fill-opacity=".35"/><rect x="44" y="80" width="72" height="30" rx="12" fill="#fff" fill-opacity=".35"/></svg>`,
  ).toString("base64")}`;
/**
 * A handed view is a screen at play: the stream the shot holds back must not read as an outage,
 * or the player marks itself offline after 10 s (player/src/live.ts) and the book shows it.
 */
export async function stillOnline(page) {
  if ((await page.$(".lanstage-offline-marker")) !== null)
    throw new Error('it shows "offline since": the held-back stream reads as an outage');
}
/**
 * The handed page's stream, answered open and empty: nothing the server pushes replaces the handed
 * state, yet the player sees a live stream. Each answer ends at once and the player reconnects
 * after its `retry` (1 s), well inside the 10 s after which it marks itself offline
 * (player/src/live.ts, stream.ts); a cut stream would put "offline since" on the shot.
 */
export const holdStream = (page) =>
  page.route("**/api/screen/device/stream", (route) =>
    route
      .fulfill({ status: 200, contentType: "text/event-stream", body: "retry: 1000\n\n" })
      .catch(() => undefined),
  );
/**
 * The demo game's cover: abstract key art in the default theme's colours (ridges under a glow, a
 * light streak, an emblem), so its card art and the stage's wash read as a game, not as the
 * person placeholder the photos use. `blur` is the stage's blurred copy of it.
 */
export const keyArt = (blur = 0) =>
  `data:image/svg+xml;base64,${Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 180" preserveAspectRatio="xMidYMid slice"><defs><linearGradient id="s" x2="0" y2="1"><stop offset="0" stop-color="#1d2142"/><stop offset="1" stop-color="#0b0d1a"/></linearGradient><radialGradient id="g" cx=".62" cy=".36" r=".45"><stop offset="0" stop-color="#b98cff" stop-opacity=".9"/><stop offset=".5" stop-color="#b98cff" stop-opacity=".3"/><stop offset="1" stop-color="#b98cff" stop-opacity="0"/></radialGradient><linearGradient id="l" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#3ddcff" stop-opacity="0"/><stop offset=".55" stop-color="#3ddcff"/><stop offset="1" stop-color="#3ddcff" stop-opacity="0"/></linearGradient><filter id="b"><feGaussianBlur stdDeviation="${blur}"/></filter></defs><rect width="320" height="180" fill="#0b0d1a"/><g filter="${blur ? "url(#b)" : "none"}"><rect width="320" height="180" fill="url(#s)"/><rect width="320" height="180" fill="url(#g)"/><path d="M0 124 46 94l32 16 44-42 36 30 40-40 38 36 34-18 50 32v72H0Z" fill="#343c66"/><path d="M0 150 58 116l38 22 54-36 46 34 50-26 74 34v36H0Z" fill="#161a2e"/><path d="M20 180 296 18l8 8L44 180Z" fill="url(#l)"/><path d="M198 30l20 28-20 28-20-28Z" fill="none" stroke="#3ddcff" stroke-width="4"/><path d="M198 46l9 12-9 12-9-12Z" fill="#f3f5ff"/><circle cx="62" cy="34" r="1.6" fill="#f3f5ff"/><circle cx="118" cy="22" r="1.2" fill="#f3f5ff"/><circle cx="272" cy="40" r="1.4" fill="#f3f5ff"/></g></svg>`,
  ).toString("base64")}`;
const COVER = keyArt();
export const GAME = { id: "g_1", name: "Demo Game", cover_url: COVER };

/** What each claim view puts in the state (mockup 04). */
export const CLAIM_OF = {
  "claim-rail": ["rail", claim("rail", "announcement", { title: "Dinner is served", body: "Café, until 19:15", level: "info" })],
  "claim-hero": ["hero", claim("hero", "hot_game", { game: GAME, players: 14, since: ago(600_000) })],
  "claim-overlay": ["overlay", claim("overlay", "match_called", { label: "Team Alpha vs Team Gamma", game_name: "Go to Stage 2 · Voice: Match 7", teams: [] })],
  // A pizza rule in the band (#1585): "Order closes at" in the band's size and colour, as its note.
  "claim-overlay-food": ["overlay", claim("overlay", "pizza_placed", { title: "Food", big_label: "Order closes at", big_text: "18:30", countdown_label: "Closes in", state: "open", seq: 7, pizzeria_name: "Demo Pizzeria", target_at: "2026-03-14T18:30:00Z", pizza_count: 12, people_count: 9, holder_name: null, orders: [{ state: "open", seq: 7, pizzeria_name: "Demo Pizzeria", target_at: "2026-03-14T18:30:00Z", closes_at: "2026-03-14T18:30:00Z", estimate_at: null, pickup: null, pizza_count: 12, people_count: 9, holder_name: null, status_text: "Open · closes 18:30 · 12 pizzas", detail_text: "12 pizzas" }] })],
  "claim-takeover": ["full", claim("full", "announcement", { title: "Please leave the hall", body: "Follow the exit signs.", level: "emergency" })],
  // A `block` override starts at the hero (contracts/screen.md): an alarm sent as one lands there.
  "claim-hero-emergency": ["hero", claim("hero", "announcement", { title: "Please leave the hall", body: "Follow the exit signs.", level: "emergency" })],
}; // prettier-ignore

export const TILES = [
  [picture("#1e3a8a", "#6d28d9"), "Setup day"],
  [picture("#065f46", "#0e7490"), "Cable art"],
  [picture("#7c2d12", "#b45309"), "Midnight pizza"],
  [picture("#4c1d95", "#be185d"), "The finals"],
  [picture("#134e4a", "#4d7c0f"), "Team photo"],
].map(([url, caption]) => ({
  url,
  caption,
  author_name: "Player One",
  posted_at: "2026-03-14T17:00:00Z",
}));

/**
 * The photo wall in the hero beside the countdown, so the hero rotates (change 6, sheets 13 and 16):
 * five tiles, the lead large; `featured` is a new photo popping over the whole box. The hero's
 * claim goes: the demo stack's Moments presets put a storyboard's title card there now and then,
 * which hid the wall until its step ended, past the shot's wait (#742).
 */
export function withPhoto(s, featured = false) {
  const photo = {
    widget: "photo",
    template: null,
    dwell_seconds: 3600,
    stale_after_seconds: null,
    view: { ...TILES[0], featured, tiles: TILES, qr: null, stale: false, empty: false },
  }; // prettier-ignore
  return {
    ...s,
    regions: s.regions.map((r) =>
      r.role !== "hero" || r.idle_view === null
        ? r
        : { ...r, claim: null, order: [0, 1], widgets: [photo, { ...r.idle_view, template: null, dwell_seconds: 15, stale_after_seconds: null }] },
    ), // prettier-ignore
  };
}

/**
 * A gap in the run of show: the rail's only row is the item the hero counts down to, which the
 * rail leaves out (player/src/hero-rail.ts), and nothing comes after it, so the rail shows its idle
 * choice, not an empty card.
 */
export function withHeroItemOnly(s) {
  // The rail leaves out only the item the hero shows, and the hero now rotates (#787): hold it on
  // its countdown, or the rail rightly keeps its one row while the hero shows another item.
  const hero = s.regions.find((r) => r.role === "hero");
  const at = hero?.widgets.findIndex((w) => w.widget === "countdown" && w.view.empty !== true);
  const next = hero?.widgets[at]?.view;
  if (next === undefined) throw new Error("the demo zone's hero lists no countdown");
  const only = (w) =>
    w.widget !== "agenda_now"
      ? w
      : { ...w, view: { ...w.view, later: [], items: w.view.items.filter((row) => row.name === next.label && row.starts_at === next.target_at) } }; // prettier-ignore
  // The rail is a pool box (#923 D4): beside its run of show it lists the pool's other picks, which
  // it rightly plays once the run of show is empty. Its run of show alone, or the idle choice shows
  // only when the clock happens to give the rail nothing else.
  const rail = (r) => {
    const widgets = r.widgets.filter((w) => w.widget === "agenda_now").map(only);
    if (widgets.length === 0) throw new Error("the demo zone's rail lists no run of show");
    return { ...r, widgets, order: widgets.map((_, i) => i) };
  };
  return {
    ...s,
    regions: s.regions.map((r) => {
      if (r.role === "hero") return { ...r, order: [at] };
      return r.role === "rail" ? rail(r) : r;
    }),
  };
}

/** Hours of counts from `first` on, one a value, as compose/stats.ts hands them to graph.ts. */
export const hoursFrom = (first, values) =>
  values.map((value, i) => ({
    time_text: `${String((first + i) % 24).padStart(2, "0")}:00`,
    value,
  }));

/** The last 24 hours online (sheet 10's "Online · 24 h"). */
const ONLINE = hoursFrom(19, [96, 80, 61, 44, 30, 22, 25, 41, 70, 104, 132, 151, 170, 166, 158, 172, 190, 201, 214, 231, 225, 212, 205, 218]); // prettier-ignore

/** The last 24 hours of chat (mockup 16's "Chat"): each hour's messages in the server. */
const CHAT = hoursFrom(19, [64, 41, 22, 9, 4, 2, 1, 3, 8, 17, 30, 42, 51, 58, 63, 77, 92, 104, 126, 118, 97, 88, 90, 112]); // prettier-ignore

/** A widget as its box `area` draws it: the activity graph's scale and hours by its width. */
export function inBox(w, area) {
  if (w.widget !== "activity_graph") return w;
  const hours = w.view.metric === "messages" ? CHAT : ONLINE;
  return { ...w, view: { ...w.view, ...graphOf(hours, unitsOf(area.columns)) } };
}

/** Sample statistics as the bot's data will bring them (#389), with sheet 10's trend arrows. */
export const SAMPLE = {
  stats: {
    members: 1240, online: 218, in_voice: 38, checked_in: 164,
    members_trend: "flat", online_trend: "up", in_voice_trend: "flat",
    online_peak: { count: 231, at: "2026-03-14T23:30:00Z", time_text: "01:30" },
    in_voice_peak: { count: 64, at: "2026-03-14T21:00:00Z", time_text: "23:00" },
    // A rush on the online count (#1497, L6 B): the mark under it.
    rush: { by: 12, minutes: 10, text: "+12 in 10 min" },
  },
  // The most played games by player-hours over the event's window (#917, stage.html's Top games):
  // twelve, as the bot sends them, of which the box draws those that fit and folds the rest into
  // "Other games" with the hours never named.
  top_games: {
    window_hours: 96,
    games: [
      ["Demo Game", 412, "flat"], ["Demo Racer", 236, "up", 1], ["Demo Quest", 233, "down", 1],
      ["Demo Arena", 121, "up", 2], ["Demo Kart", 98, null], ["Demo Tactics", 64, "flat"],
      ["Demo Puzzle", 41, "down", 2], ["Demo Rally", 30, "flat"], ["Demo Siege", 22, "flat"],
      ["Demo Golf", 14, "up", 1], ["Demo Chess", 9.5, "flat"], ["Demo Pinball", 4, null],
    ].map(([name, hours, move, moved], i) => ({
      game_id: `g_${i + 1}`, name, rank: i + 1, hours,
      level: Math.max(1, Math.round((10 * hours) / 412)),
      ...(move === null ? { tag: "new" } : { move, ...(moved ? { moved } : {}) }),
      ...(moved >= 2 && move === "up" ? { tag: "rising" } : {}),
    })),
    others: { hours: 17 },
  },
  // The busy public voice rooms (mockup 12's Voice rooms), from `bot.voice.counted`.
  voice_rooms: {
    rooms: [
      // BUSY on the busiest room only, one mark a box (#1497, L6 B).
      { name: "Lobby", member_count: 14, busy: true },
      { name: "Match 3 · Team A", member_count: 5 },
      { name: "Match 3 · Team B", member_count: 5 },
      { name: "Lobby 2", member_count: 4 },
    ],
  },
  // The last 24 hours by the hour (sheet 10's "Online · 24 h").
  activity_graph: {
    metric: "online",
    label: "Online · 24 h",
    peak: { count: 231, at: "2026-03-14T23:30:00Z", time_text: "01:30" },
    // Its scale and named hours come from graph.ts by its box's width (inBox).
  },
}; // prettier-ignore
/** Chat on the activity graph (mockup 16): the hour's totals and the busiest hour. */
const CHAT_GRAPH = {
  metric: "messages",
  label: "Chat · 24 h",
  peak: { count: 126, at: "2026-03-14T13:00:00Z", time_text: "13:00" },
};
const STATISTICS = ["online", "voice", "top_games", "right_now"];
const overlaps = (a, b) =>
  a.column < b.column + b.columns && b.column < a.column + a.columns &&
  a.row < b.row + b.rows && b.row < a.row + a.rows; // prettier-ignore

/**
 * The zone's `stats` regions given the sample counts: Portrait's Right now, Ambient's line. The
 * demo stack counts zeros, no content (#923 sheet 02), so a box of `stats` only waits (waiting.ts)
 * and comes back here at its layout area, as the server draws it once counted (as withStats).
 */
export function withCounts(s) {
  const view = { ...SAMPLE.stats, qr: null, stale: false, empty: false };
  const counted = (w) => (w.widget !== "stats" ? w : { ...w, view });
  const rail = s.regions.find((r) => r.id === "rail");
  const stats = { widget: "stats", template: null, embed: null, dwell_seconds: 15, stale_after_seconds: null, view }; // prettier-ignore
  const back = s.layout.regions
    .filter((r) => !s.regions.some((d) => d.id === r.id) && r.widgets.length > 0)
    .filter((r) => r.widgets.every((w) => w.widget === "stats"))
    .map((r) => ({ ...rail, id: r.id, role: null, area: r.area, order: [0], idle: "logo", idle_view: null, claim: null, widgets: [stats] })); // prettier-ignore
  // A box of `stats` alone in the layout that the server drew picks from the pool (#923), so it
  // may turn to another widget for longer than the shot waits: held on its counts (#966).
  const own = new Set(s.layout.regions.filter((r) => r.widgets.length > 0 && r.widgets.every((w) => w.widget === "stats")).map((r) => r.id)); // prettier-ignore
  // A box that took a waiting box's cells (Portrait's rail over Right now's rows, #984) has its
  // layout area back once the counts come, as the server composes it then.
  const ownArea = (r) => {
    const laid = s.layout.regions.find((l) => l.id === r.id);
    return laid !== undefined && back.some((b) => overlaps(b.area, r.area)) ? laid.area : r.area;
  };
  const regions = s.regions.map((r) =>
    own.has(r.id) && r.widgets.some((w) => w.widget !== "stats")
      ? { ...r, area: ownArea(r), widgets: [stats], order: [0] }
      : { ...r, area: ownArea(r), widgets: r.widgets.map(counted) },
  );
  return { ...s, regions: [...regions, ...back] };
}

/** One screen at the event: the header leaves the zone's name out (`screen_name` auto). */
export function withOneScreen(s) {
  return { ...s, zone: { ...s.zone, show_name: false } };
}

/**
 * Dashboard with its statistics: the server leaves the four boxes out while their source is not
 * there (contracts/screen.md, Boxes waiting for their source), so they come back here at the
 * layout's areas, with the hero and the rail at theirs, as the server composes them once the
 * statistics reach it.
 */
export function withStats(s) {
  const placed = new Map(s.layout.regions.map((r) => [r.id, r]));
  if (!STATISTICS.every((id) => placed.has(id))) throw new Error("the demo zone is not on the Dashboard"); // prettier-ignore
  return withStatsOf(s, STATISTICS);
}

/**
 * A living layout's shape held (#1496) with the statistics boxes it has back, as withStats does
 * for the Dashboard: Busy's three, Quiet's Right now, and their 9:16 variants'.
 */
export function withShapeStats(s) {
  const placed = new Set(s.layout.regions.map((r) => r.id));
  const ids = STATISTICS.filter((id) => placed.has(id));
  if (ids.length === 0) throw new Error(`the layout ${s.layout.id} has no statistics box`);
  return withStatsOf(s, ids);
}

function withStatsOf(s, ids) {
  const placed = new Map(s.layout.regions.map((r) => [r.id, r]));
  const rail = s.regions.find((r) => r.id === "rail");
  if (rail === undefined) throw new Error("the demo zone's layout has no rail");
  const boxes = ids.map((id) => {
    const area = placed.get(id).area;
    const widgets = placed.get(id).widgets.map((w) => ({
      widget: w.widget,
      template: null,
      embed: null,
      dwell_seconds: 15,
      stale_after_seconds: null,
      view: { ...SAMPLE[w.widget], qr: null, stale: false, empty: false },
    }));
    const box = { ...rail, id, role: null, area, order: [0], idle: "logo", idle_view: null };
    return { ...box, claim: null, widgets: widgets.map((w) => inBox(w, area)) };
  });
  // The counted boxes replace the server's waiting ones; the hero, the rail and a box grown over
  // their cells get their layout areas back. The hero's rotation leaves out `stats`: shown there,
  // the box would show its idle choice (one place at a time, #787 D7) part of the time.
  const back = (r) => r.id === "hero" || r.id === "rail" || boxes.some((b) => overlaps(b.area, r.area)); // prettier-ignore
  const regions = s.regions
    .filter((r) => !ids.includes(r.id))
    .map((r) => {
      const area = back(r) ? (placed.get(r.id)?.area ?? r.area) : r.area;
      return r.id === "hero" ? { ...r, area, order: r.order.filter((i) => r.widgets[i]?.widget !== "stats") } : { ...r, area }; // prettier-ignore
    });
  const at = regions.findIndex((r) => r.id === "rail");
  return { ...s, regions: [...regions.slice(0, at), ...boxes, ...regions.slice(at)] };
}

/**
 * Dashboard with chat on its graph (mockup 16): the online box draws `metric: messages`, each bar
 * an hour's messages, beside the other statistics.
 */
export function withChat(s) {
  const stats = withStats(s);
  const chat = (r, w) =>
    w.widget === "activity_graph" ? inBox({ ...w, view: { ...w.view, ...CHAT_GRAPH } }, r.area) : w;
  return {
    ...stats,
    regions: stats.regions.map((r) =>
      r.id === "online" ? { ...r, widgets: r.widgets.map((w) => chat(r, w)) } : r,
    ),
  };
}

/** The Dashboard views handed sample statistics, each with what it is handed (screens.mjs). */
export const DASHBOARD_HANDS = {
  dashboard: withStats,
  "dashboard-chat": withChat,
  "dashboard-showcase": (s) => withShowcase(withStats(s)),
  "dashboard-coming-hours": (s) => withComingHours(withStats(s)),
  "dashboard-coming-hours-short": (s) => withComingHours(withStats(s), true),
  "dashboard-showcase-small": (s) => withSmallShowcase(withStats(s)),
};

/**
 * Dashboard during a showcase (contracts/screen.md, The hero role and the showcase): a spotlight in
 * the hero, grown to 8×10, and two boxes beside it, `rail` picked first, stacked in layout order:
 * `online` and `rail`, 4×5 each (src/compose/showcase.ts). `voice`, `top_games` and `right_now`
 * pause. The rail stays on its countdown, the tallest widget its box has to fit.
 */
export function withShowcase(s) {
  const kept = ["online", "rail"];
  const paused = new Set(["voice", "top_games", "right_now"]);
  const spotlight = claim("hero", "announcement", { title: "Grand final on stage", body: "Seats open 20:30 · bring your own headset", level: "info" }); // prettier-ignore
  return {
    ...s,
    regions: s.regions.flatMap((r) => {
      if (paused.has(r.id)) return [];
      if (r.id === "hero")
        return [{ ...r, claim: spotlight, area: { column: 1, row: 2, columns: 8, rows: 10 } }];
      const i = kept.indexOf(r.id);
      if (i < 0) return [r];
      const area = { column: 9, row: 2 + 5 * i, columns: 4, rows: 5 };
      if (r.id !== "rail") return [{ ...r, area, widgets: r.widgets.map((w) => inBox(w, area)) }];
      return [{ ...holdRail(r, "countdown", "countdown"), area }];
    }),
  };
}

/**
 * Dashboard's showcase in a zone that does not grow its hero (`grow_for_showcase: false`): the
 * spotlight stays in the 4×5 hero beside the boxes, so its title, three lines or more at a grown
 * hero's type, takes the claim's own type and leaves the body whole (#528). The rail stays on its
 * run of show: with a claim in the hero no countdown there takes the rail's away
 * (player/src/hero-rail.ts), so the rail would turn to it and the shot could catch the two
 * crossfading (#532).
 */
export function withSmallShowcase(s) {
  const spotlight = claim("hero", "announcement", { title: "Grand final on the main stage", body: "Seats open 20:30 · bring your own headset", level: "info" }); // prettier-ignore
  return {
    ...s,
    regions: s.regions.map((r) => {
      if (r.id === "hero") return { ...r, claim: spotlight };
      return r.id === "rail" ? holdRail(r, "agenda_now", "run of show") : r;
    }),
  };
}

/**
 * A showcase in a hero that cannot grow (Portrait's, a whole screen wide; Ambient's, ten columns
 * of twelve): the spotlight in the hero as it is, at the large type of a large hero (#546).
 */
export function withHeroShowcase(s) {
  const spotlight = claim("hero", "announcement", { title: "Grand final on stage", body: "Seats open 20:30 · bring your own headset", level: "info" }); // prettier-ignore
  return { ...s, regions: s.regions.map((r) => (r.role === "hero" ? { ...r, claim: spotlight } : r)) }; // prettier-ignore
}

/**
 * The rail held on its `pick` widget, so it never turns during the shot. Empty as the player
 * takes it (`agendaOf`, player/src/hero-rail.ts): only `empty: true`, so the two cannot drift.
 */
function holdRail(r, pick, what) {
  const i = r.widgets.findIndex((w) => w.widget === pick && w.view.empty !== true);
  if (i < 0) throw new Error(`the demo Dashboard's rail has no ${what} to show`);
  return { ...r, order: [i] };
}

/** The claim of mockup 04 a view is named for, placed in its role's region of `s`. */
export const withClaim = (view) => (s) => {
  const [role, placed] = CLAIM_OF[view];
  return { ...s, regions: s.regions.map((r) => (r.role === role ? { ...r, claim: placed } : r)) };
};

/** An emergency takeover over whatever layout the zone is on (contracts/screen.md, Claims). */
export const withTakeover = withClaim("claim-takeover");
