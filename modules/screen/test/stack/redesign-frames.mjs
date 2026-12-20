// The redesign's frames for Playing now and the run of show (#1088; docs/design/screen-redesign/:
// r3-10a, r2-10b, r2-10c, 10b), one shot each at 1920 × 1080 in the Default and Synthwave themes,
// for the lead's plan-vs-build check. Handed, as the demo stack has no bot: each game with its
// names, trend and, with room, its facts (playing-fixture.mjs), its art the player's own
// (game-art.ts); the run of show with the next
// item's card, a short day schedule and the coming hours as a stair.
import { timelineFields } from "../../src/compose/timeline.ts";
import { unitsOf } from "./coming-hours.mjs";
import { playingGames } from "./playing-fixture.mjs";
import { REDESIGN_DRAWN, held } from "./redesign-shots.mjs";

/** The themes the frames are taken in. */
export const FRAME_THEMES = ["default", "synthwave"];

const MIN = 60_000;
/**
 * Title, the name the coming hours' bar carries (frame 10b: short names, a stair's label is one
 * line), kind, start and end in minutes from now, place: the frames' evening.
 */
const EVENING = [
  ["Last call · Demo Game Warm-up", "Last call", "activity", 12, 40, "Stage"],
  ["Demo Game Warm-up", "Warm-up", "activity", 22, 50, null],
  ["Demo Arena 2v2", "Demo Arena 2v2", "tournament", 42, 90, null],
  ["Quiet hours", "Quiet hours", "quiet_hours", 120, 360, null],
];

/** The rest of the frames' day in a tall box (01c, r2-10c): title and start in minutes from now. */
/** Minutes from now, or `{ day }`: that minute of the next day in the zone, as the frames' Saturday. */
const LATER = [
  ["Pizza order 2 ready", 52],
  ["Quiet hours begin", 112],
  ["Breakfast", { day: 600 }],
  ["Demo Game Cup final", { day: 780 }],
];

/**
 * The run of show with both pages for a box `columns` of the grid's twelve wide; `more` rows of
 * the day's rest after the next items, for a box as tall as the Dashboard's merged column.
 */
export function runOfShow(s, columns, more = 0) {
  const now = Date.now();
  const iso = (m) => new Date(now + m * MIN).toISOString();
  const time = (at) => new Intl.DateTimeFormat("en-GB", { timeZone: s.tenant.time_zone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(Date.parse(at)); // prettier-ignore
  const agenda = EVENING.map(([title, , kind, from, to, location], n) => ({
    id: `fr_${String(n)}`, title, kind, starts_at: iso(from), ends_at: iso(to), delay_minutes: 0,
    location, visibility: "public", status: "scheduled", zone: null,
  })); // prettier-ignore
  const bars = agenda.map((a, n) => ({ ...a, title: EVENING[n][1] }));
  const row = (a, state) => ({
    id: a.id, name: a.title, state, starts_text: time(a.starts_at), ends_text: time(a.ends_at),
    starts_at: a.starts_at, ends_at: a.ends_at, delay_minutes: 0, location: a.location, kind: a.kind,
  }); // prettier-ignore
  const line = timelineFields(bars, { nowMs: now, timeZone: s.tenant.time_zone, zoneKey: s.zone?.key, unitsWide: unitsOf(columns), orders: [], time }); // prettier-ignore
  if (line === null) throw new Error("the frames' evening left the coming hours empty");
  return {
    title: "Run of show", heading: "Run of show", page: "Next",
    pages: [{ state: "on" }, { state: "off" }],
    items: [row(agenda[0], "next")],
    later: [
      row(agenda[1], "next"),
      row(agenda[2], "next"),
      ...LATER.slice(0, more).map(([title, at], n) => [title, typeof at === "number" ? at : 1440 - minuteOfDay(now, s.tenant.time_zone) + at.day, n]).map(([title, from, n]) => row({ id: `fr_l${String(n)}`, title, starts_at: iso(from), ends_at: iso(from + 30), location: null, kind: "activity" }, "next")), // prettier-ignore
    ],
    hours: { ...line, page: "Hours", pages: [{ state: "off" }, { state: "on" }] },
  }; // prettier-ignore
}

/** The minute of the day `ms` is in the zone. */
function minuteOfDay(ms, timeZone) {
  const [h, m] = new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(ms).split(":").map(Number); // prettier-ignore
  return h * 60 + m;
}

/** The Pulse's hero on `games` games and its rail on the run of show, as each frame draws them. */
export const FRAME_PULSE = {
  "frame-r3-10a": { games: 5, page: "next" },
  "frame-r2-10b": { games: 8, page: "next" },
  "frame-10b": { games: 2, page: "hours" },
};

export const playingView = (games) => ({ available: true, games: playingGames(games) });

/** What each frame draws before its shot, and what it waits for: its run of show's page. */
export const FRAME_DRAWN = {
  ...Object.fromEntries(Object.keys(FRAME_PULSE).map((view) => [view, ".lanstage-region--hero > .lanstage-widget--now_playing .lanstage-widget__row"])), // prettier-ignore
  "frame-r2-10c": ".lanstage-widget--now_playing .lanstage-widget__row",
};
export const FRAME_CHECKS = Object.fromEntries(
  Object.entries(FRAME_PULSE).map(([view, { page }]) => [
    view,
    (p) => held(p, REDESIGN_DRAWN[page === "next" ? "dashboard-run-of-show-next" : "dashboard-run-of-show-hours"]), // prettier-ignore
  ]),
);

/** The frames' views and their layouts: the Pulse's, and the Dashboard's small box. */
export const FRAME_VIEWS = [
  ...Object.keys(FRAME_PULSE).map((view) => [view, "pulse"]),
  ["frame-r2-10c", "dashboard"],
];
