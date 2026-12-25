// #919's widgets (docs/design/widgets.md), handed to the main zone's Pulse as screens.mjs hands its
// other views: a milestone's card holding the rail at the party level and at the quiet calm one, a
// new photo popping over the hero, and the "starts in" chip inside the hero in its last minutes.
// Their empty state is the frame without them: a box with nothing to cheer skips the card, and a
// chip with nothing ahead is not drawn (test/player-pops.test.ts).
import { TILES, claim } from "./handed.mjs";

const inMs = (ms) => new Date(Date.now() + ms).toISOString();
const entry = (widget, view) => ({
  widget,
  template: null,
  embed: null,
  dwell_seconds: 3600,
  stale_after_seconds: null,
  view: { qr: null, stale: false, empty: false, ...view },
});

export const POP_VIEWS = [
  "milestone-party",
  "milestone-calm",
  "milestone-full",
  "milestone-full-name",
  "milestone-full-long-name",
  "milestone-game",
  "milestone-full-game",
  "photo-pop-over-hero",
  "next-chip",
  "food-arrived",
  "food-band",
];

/** The views whose rail a milestone holds, or covers full screen: no run of show to wait for. */
export const RAIL_HELD = [
  "milestone-party",
  "milestone-calm",
  "milestone-full",
  "milestone-full-name",
  "milestone-full-long-name",
  "milestone-game",
  "milestone-full-game",
  "food-arrived",
];

/** What each view draws before its shot (screens.mjs waits for it, as for NEW_VIEWS). */
export const POP_DRAWN = {
  "food-band": ".lanstage-region--_overlay > .lanstage-widget--food_status .lanstage-widget__label",
  "milestone-party": ".lanstage-region--rail > .lanstage-widget--milestone .lanstage-widget__big",
  "milestone-calm": ".lanstage-region--rail > .lanstage-widget--milestone .lanstage-widget__big",
  "milestone-full":
    ".lanstage-region--_full > .lanstage-widget--milestone .lanstage-widget__fx canvas",
  "milestone-full-name":
    ".lanstage-region--_full > .lanstage-widget--milestone .lanstage-widget__fx canvas",
  "milestone-full-long-name":
    ".lanstage-region--_full > .lanstage-widget--milestone .lanstage-widget__fx canvas",
  "milestone-game": ".lanstage-region--rail > .lanstage-widget--milestone .lanstage-widget__big",
  "milestone-full-game":
    ".lanstage-region--_full > .lanstage-widget--milestone .lanstage-widget__fx canvas",
  "photo-pop-over-hero": ".lanstage-region--hero > .lanstage-widget--photo_pop img",
  "food-arrived":
    ".lanstage-region--rail > .lanstage-widget--food_status .lanstage-widget__arrived-qr img",
  "next-chip":
    ".lanstage-region--hero > .lanstage-region__chip:not([hidden]) .lanstage-widget__chip-time",
};

// The card as the server composes it (src/compose/milestones.ts), reached a moment ago. Its
// times, and the full screen's, count from the call, as the page fetches the state it draws:
// fixed at import, a shot late in a long shard drew the bar run out and the effects long begun.
const milestone = () => ({
  kind: "hours",
  value: 1000,
  value_text: "1,000",
  label: "hours played",
  text: "1,000 hours played",
  // In its box after the full screen's minute (r5-04): two minutes in, its line and its bar as
  // src/compose/milestone-full.ts (milestoneBox) sends them, the bar draining to the 5 minutes.
  reached_at: inMs(-120_000),
  reached_text: "reached 23:29 · since the doors",
  drain: { at: inMs(180_000), end: inMs(420_000), stage: "hold" },
});

// A newly reached mark's full screen first (#1184, frame r5-03), as milestone-full.ts builds it:
// 20 s into its minute, at the lively level, the ticker kept.
const milestoneFull = () => ({
  ...milestone(),
  reached_at: inMs(-20_000),
  full: {
    kicker: "New record",
    label: "hours played together",
    reached_text: "since the doors opened Fri 16:00 · reached 23:31",
    tiles: [
      { value: "412 h", label: "Demo Game, the most" },
      { value: "212", label: "online now" },
      { value: "2,500 h", label: "the next mark" },
    ],
  },
  drain: { at: inMs(40_000), end: inMs(100_000) },
  fx: { kinds: "fireworks-confetti-sparkles", from: inMs(-20_000) },
  // Its own date and clock top right (#1240), filled by the player.
  head_clock: true,
});

// The same while the bot's window is shorter than the time since the doors (#1242): the top game
// is named alone, as it has no hours since then.
const milestoneFullName = () => {
  const m = milestoneFull();
  const tiles = [{ value: "Demo Game", label: "the most played" }, ...m.full.tiles.slice(1)];
  return { ...m, full: { ...m.full, tiles } };
};

/** A game's name of 40 characters as the top game (#1585): a smaller step, two lines at most. */
export const LONG_GAME_NAME = "Demo Interstellar Championship Racing XL";
const milestoneFullLongName = () => {
  const m = milestoneFullName();
  return { ...m, full: { ...m.full, tiles: [{ ...m.full.tiles[0], value: LONG_GAME_NAME }, ...m.full.tiles.slice(1)] } }; // prettier-ignore
};

/** One game's players (#1497, U8 A): the label names the game, full screen and in its box. */
const GAME = { kind: "game", value: 20, value_text: "20", label: "of us in Demo Racer", text: "20 of us in Demo Racer" }; // prettier-ignore
const milestoneFullGame = () => {
  const m = milestoneFull();
  const tiles = [m.full.tiles[0], { value: "212", label: "online now" }, { value: "30", label: "the next mark" }]; // prettier-ignore
  return { ...m, ...GAME, full: { ...m.full, label: GAME.label, tiles } };
};

/** Frame r5-03's own counts and times (pvb-shots.mjs, `pvb-r5-03-milestone-full`). */
const milestoneFrame = () => {
  const m = milestoneFull();
  const tiles = [m.full.tiles[0], { value: "218", label: "online now" }, { value: "1,500 h", label: "the next mark" }]; // prettier-ignore
  return {
    ...m,
    full: { ...m.full, reached_text: "since the doors opened Fri 16:00 · reached 23:07", tiles },
  };
};

/**
 * Frame r5-04's box (pvb-shots.mjs, `pvb-r5-04-milestone-box`): its line, and its bar at the
 * frame's 42 % when drawn, 3 min 19 s after the mark, of the box's 4 minutes after the full screen.
 */
const milestoneFrameBox = () => {
  const reached = -199_000;
  const [from, until] = [reached + 60_000, reached + 300_000];
  return {
    ...milestone(),
    reached_at: inMs(reached),
    reached_text: "reached 23:07 · since the doors",
    drain: { at: inMs(until), end: inMs(2 * until - from), stage: "hold" },
    until: inMs(until),
  };
};

/** The box's card of each view that holds the rail with one. */
const BOX = {
  "milestone-party": () => ({ ...milestone(), until: inMs(180_000) }),
  "milestone-calm": () => ({ ...milestone(), until: inMs(180_000) }),
  "milestone-game": () => ({ ...milestone(), ...GAME, until: inMs(180_000) }),
  "pvb-r5-04-milestone-box": milestoneFrameBox,
};

/** The full screen's claim of each view that draws one. */
const FULL = {
  "milestone-full": milestoneFull,
  "milestone-full-name": milestoneFullName,
  "milestone-full-long-name": milestoneFullLongName,
  "milestone-full-game": milestoneFullGame,
  "pvb-r5-03-milestone-full": milestoneFrame,
};

/** A pizza rule in the band (#1585): "Order closes at" in the band's size and colour, as its note. */
const ORDER = { state: "open", seq: 7, pizzeria_name: "Demo Pizzeria", target_at: inMs(11 * 60_000), closes_at: inMs(11 * 60_000), estimate_at: null, pickup: null, pizza_count: 12, people_count: 9, holder_name: null, status_text: "Open · closes 18:30 · 12 pizzas", detail_text: "12 pizzas" }; // prettier-ignore
const BAND_FOOD = { title: "Food", big_label: "Order closes at", big_text: "18:30", countdown_label: "Closes in", countdown_at: ORDER.closes_at, state: "open", seq: 7, pizzeria_name: "Demo Pizzeria", target_at: ORDER.target_at, pizza_count: 12, people_count: 9, holder_name: null, orders: [ORDER] }; // prettier-ignore

/**
 * The food box six minutes after its order came (#1184, r5-02), as src/compose/food-view.ts
 * (arrivedOf) sends it; the hub's QR stands in for the order's page, as the stack has no order.
 */
function arrivedFood(s) {
  const hub = s.regions.flatMap((r) => r.widgets).find((w) => w.widget === "qr")?.view;
  if (hub === undefined) throw new Error("the demo zone draws no hub QR");
  const at = inMs(-6 * 60_000);
  const order = { state: "arrived", seq: 2, pizzeria_name: "Demo Pizzeria", pizza_count: 14, people_count: 11, status_text: "Pizza is here · collect at the info desk", detail_text: null }; // prettier-ignore
  return {
    title: "Food",
    state: "arrived",
    seq: 2,
    pizzeria_name: "Demo Pizzeria",
    orders: [order],
    arrived: {
      order_text: "Order 2",
      place: "the info desk",
      holder: null,
      counts_text: "14 pizzas · 11 people",
      arrived_text: `arrived ${new Date(at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: s.tenant?.time_zone ?? "UTC" })}`, // prettier-ignore
      at,
      qr: { url: hub.url, image_url: hub.image_url },
    },
  };
}

/** A region with `extra` added; `turn`: it takes part, so its queue jump holds the box. */
function adding(r, extra, turn) {
  const widgets = [...r.widgets, extra];
  return {
    ...r,
    claim: null,
    widgets,
    ...(turn ? { order: [...r.order, widgets.length - 1] } : {}),
  };
}

export function withPops(view) {
  return (s) => {
    const next = s.regions.find((r) => r.role === "hero")?.idle_view?.view;
    if (next === undefined && view === "next-chip")
      throw new Error("the demo zone's hero has no next item");
    const level =
      view === "milestone-calm" ? "calm" : view === "milestone-party" ? "party" : "lively";
    const regions = s.regions.map((r) => {
      if (view in FULL)
        return r.role === "full"
          ? { ...r, claim: { ...claim("full", "milestone", FULL[view]()), keep_ticker: true } }
          : r;
      if (view in BOX && r.role === "rail") return adding(r, entry("milestone", BOX[view]()), true);
      if (view === "food-arrived" && r.role === "rail") {
        // The box is the rail's only turn: food_status jumps no queue (director.ts), so among the
        // rail's others the clock (rotation.ts) reaches it once an hour only after their dwells,
        // past the shot's 30 s wait. A rail draws no turn marks, so the shot looks the same.
        const fed = adding(r, entry("food_status", arrivedFood(s)), false);
        return { ...fed, order: [fed.widgets.length - 1] };
      }
      if (view === "food-band" && r.role === "overlay")
        return { ...r, claim: claim("overlay", "pizza_placed", BAND_FOOD) };
      if (view === "photo-pop-over-hero" && r.role === "hero") {
        const pop = { ...TILES[3], until: inMs(600_000) };
        return adding(r, entry("photo_pop", pop), true);
      }
      if (view === "next-chip" && r.role === "hero") {
        // The hero on the photo wall, the chip over it counting the next item's last minutes.
        const wall = entry("photo", {
          ...TILES[0],
          featured: false,
          featured_until: null,
          tiles: TILES,
        });
        const chip = entry("next_chip", { label: next.label, target_at: inMs(240_000), starts_text: null, location: null }); // prettier-ignore
        return { ...r, claim: null, widgets: [wall, chip], order: [0] };
      }
      return r;
    });
    return { ...s, display: { ...s.display, motion_level: level }, regions };
  };
}
