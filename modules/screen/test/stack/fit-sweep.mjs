// The fit sweep (#1088; docs/design/widgets.md, Fit rules): every list widget with 1, 5, 12, 24,
// 60 and 90 items, and one with a 32-character nick, in a box and the hero of the Dashboard and
// the hero and the rail of the Pulse, at 1920 × 1080 and 2560 × 1440, each checked by the layout
// guard (guard.mjs) for cut, clipped or overflowing text, no PNG; and one view a preset, the
// longest list with the nick in a Dashboard box, so every theme's own boxes are swept too.

export const FIT_COUNTS = [1, 5, 12, 24, 60, 90];
export const NICK = "ThisNickIsExactlyThirtyTwoChars!";

const NAMES = ["Nova", "Kestrel", "Juno", "Pike", "Vega", "Orion", "Lyra", "Talon", "Ember"];
const name = (i) => `${NAMES[i % NAMES.length]}${i < NAMES.length ? "" : String(i)}`;
const GAMES = ["Demo Quest", "Demo Racer", "Demo Tactics", "Demo Kart", "Demo Farm", "Demo Arena"];
const game = (i) => `${GAMES[i % GAMES.length]}${i < GAMES.length ? "" : ` ${String(i)}`}`;
const desc = (n, i) => n - i;

/** Each list type's view with `n` items, the first named `first` where given. */
const LISTS = {
  voice_rooms: (n, first) => ({
    rooms: Array.from({ length: n }, (_, i) => ({ name: i === 0 && first ? first : `Room ${name(i)}`, member_count: desc(n, i) })), // prettier-ignore
  }),
  leaderboard: (n, first) => ({
    title: "Cup standings",
    rows: Array.from({ length: n }, (_, i) => ({ rank: String(i + 1), name: i === 0 && first ? first : name(i), points: String(1000 - i) })), // prettier-ignore
  }),
  now_playing: (n, first) => ({
    available: true,
    games: Array.from({ length: n }, (_, i) => ({ game_id: `g_${String(i)}`, name: i === 0 && first ? first : game(i), players: desc(n, i) })), // prettier-ignore
  }),
  top_games: (n, first) => ({
    window_hours: 24,
    games: Array.from({ length: n }, (_, i) => ({ game_id: `g_${String(i)}`, name: i === 0 && first ? first : game(i), rank: i + 1, hours: 10 * (n - i), level: Math.max(1, 10 - i), move: "flat" })), // prettier-ignore
  }),
};
export const FIT_TYPES = Object.keys(LISTS);

/** A rotation's entry of `type` with `n` items, as compose gives one. */
export const fitEntry = (type, n, first) => ({
  widget: type,
  template: null,
  embed: null,
  dwell_seconds: 3600,
  stale_after_seconds: null,
  view: { ...LISTS[type](n, first), qr: null, stale: false, empty: false },
});

/** The boxes swept on each layout, by region id: a box, the hero and the rail. */
export const FIT_BOXES = {
  dashboard: ["right_now", "hero", "voice", "rail"],
  pulse: ["hero", "rail"],
};

/** `s` with each region of `held` (id → entry) holding only that entry, no claim over it. */
export const holding = (s, held) => ({
  ...s,
  regions: s.regions.map((r) => (r.id in held ? { ...r, widgets: [held[r.id]], order: [0], claim: null } : r)), // prettier-ignore
});

/**
 * The sweep's views on `layout`, each [name, hand, drawn]: for each count, as many views as there
 * are types, each box a different type in each, so every type meets every box at every count in
 * a few page loads; then the nick first in each box's list. `base` hands the layout's
 * boxes all drawn first.
 */
export function fitViews(layout, base = (s) => s) {
  const boxes = FIT_BOXES[layout];
  const views = [];
  for (const n of FIT_COUNTS)
    for (let turn = 0; turn < FIT_TYPES.length; turn++) {
      const held = Object.fromEntries(boxes.map((id, i) => [id, FIT_TYPES[(i + turn) % FIT_TYPES.length]])); // prettier-ignore
      const drawn = boxes.map((id) => `.lanstage-region--${id} > .lanstage-widget--${held[id]}`).join(", "); // prettier-ignore
      const entries = Object.fromEntries(boxes.map((id) => [id, fitEntry(held[id], n)]));
      views.push([`fit-${layout}-${String(n)}-turn${String(turn + 1)}`, (s) => holding(base(s), entries), drawn]); // prettier-ignore
    }
  // The nick first in each box's list, a type a box, as one place at a time wants (turns.ts).
  const nick = Object.fromEntries(boxes.map((id, i) => [id, fitEntry(FIT_TYPES[i % FIT_TYPES.length], 24, NICK)])); // prettier-ignore
  views.push([`fit-${layout}-nick`, (s) => holding(base(s), nick), `.lanstage-region--${boxes[0]} > .lanstage-widget`]); // prettier-ignore
  return views;
}

/** The one view a preset is swept with: the longest leaderboard with the nick in a box. */
export const presetView = (base = (s) => s) => [
  "fit-preset-board-90-nick",
  (s) => holding(base(s), { right_now: fitEntry("leaderboard", 90, NICK) }),
  ".lanstage-region--right_now > .lanstage-widget--leaderboard",
];
