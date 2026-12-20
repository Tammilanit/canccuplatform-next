// The activity graph as design v8 sheet 16 draws it (#987), in the screen shots: each form and
// metric in a Dashboard box, the Pulse's hero and its rail, handed as the bot's hours would give
// them (the demo stack has no bot, handed.mjs). The views follow src/compose/activity.ts, which
// test/compose-activity.test.ts holds to its contract; the scale and named hours are graph.ts's own.
import { graphOf } from "../../src/compose/graph.ts";
import { SAMPLE } from "./handed.mjs";
import { unitsOf } from "./coming-hours.mjs";

/** Sheet 16's four themes, as the built-in themes draw them: Default, Light, Demo night, Hostile. */
export const GRAPH_THEMES = ["default", "daylight", "synthwave", "terminal"];
export const GRAPH_VIEWS = [
  ["dashboard-graphs", "dashboard"],
  ["pulse-graphs", "pulse"],
  // A chart as the Pulse hero's turn, its foot under the hours (#1102); the guard's too.
  ["pulse-chart-hero", "pulse"],
];

const DAYS = ["Thu", "Fri", "Sat"];
const GAMES = ["Demo Game", "Demo Quest", "Demo Racer", "Demo Arena", "Demo Kart"];
/** The event so far: Thursday 17:00 to Saturday 18:00, 50 hours, the hall's evenings busiest. */
const EVENT = Array.from({ length: 50 }, (_, i) => {
  const hour = (17 + i) % 24;
  const day = DAYS[Math.floor((17 + i) / 24)];
  const evening = hour >= 18 || hour < 2;
  const night = hour >= 2 && hour < 9;
  const online = Math.round((evening ? 190 : night ? 45 : 110) + 20 * Math.sin(i / 3) + i);
  return {
    day,
    hour,
    time_text: `${String(hour).padStart(2, "0")}:00`,
    online,
    in_voice: Math.round(online / 4),
    messages: Math.round(online * 1.5 + 30 * Math.cos(i / 2)),
    games: Math.round(online / 3),
    top: GAMES[i % 7 < 3 ? 0 : i % 5] ?? GAMES[0],
  };
});
const LAST_DAY = EVENT.slice(-24);

/** A widget as the server hands it, its graph sized for a box `columns` of 12 wide. */
const widget = (view) => ({
  widget: "activity_graph", template: null, embed: null, dwell_seconds: 3600, stale_after_seconds: null,
  view: { ...view, qr: null, stale: false, empty: false },
}); // prettier-ignore

const peakOf = (hours, key) => hours.reduce((best, h) => (h[key] > best[key] ? h : best));

/** Bars of `key` over `hours`; over more than a day, each day named at its first hour. */
function bars(hours, key, label, columns, extra = {}) {
  const series = hours.map((h) => ({ time_text: h.time_text, value: h[key] }));
  const days = hours.length > 24 ? hours.map((h, i) => (i > 0 && h.day !== hours[i - 1].day ? h.day : undefined)) : undefined; // prettier-ignore
  const peak = peakOf(hours, key);
  const when = hours.length > 24 ? `${peak.day} ${peak.time_text}` : peak.time_text;
  const graph = graphOf(series, unitsOf(columns), days);
  const shape = hours.length > 48 ? "dense" : "bars";
  return { metric: key, type: "bars", label, meta: `peak ${peak[key]}${key === "games" ? " h" : ""} · ${when}`, shape, ...graph, ...extra }; // prettier-ignore
}

function area(hours, key, label, columns) {
  const view = bars(hours, key, label, columns);
  const points = view.points.map((p, i) => ({ ...p, from: (view.points[i - 1] ?? p).level }));
  return { ...view, type: "area", shape: "area", points };
}

/** Each bar in its top game's colour, the legend's four, initials on each one's highest bar. */
function byGame(hours, columns) {
  const view = bars(hours, "online", "Online · 24 h", columns);
  const count = (g) => hours.filter((h) => h.top === g).length;
  const legend = [...GAMES].sort((a, b) => count(b) - count(a)).slice(0, 4);
  const highest = new Map();
  hours.forEach((h, i) => {
    const best = highest.get(h.top);
    if (legend.includes(h.top) && (best === undefined || h.online > hours[best].online)) highest.set(h.top, i); // prettier-ignore
  });
  const initials = (name) =>
    name
      .split(" ")
      .map((w) => w[0])
      .join("");
  // Three bars apart at least, the highest first, as activity.ts keeps them.
  const marks = new Map();
  for (const [name, at] of [...highest.entries()].sort(
    ([, a], [, b]) => hours[b].online - hours[a].online,
  ))
    // prettier-ignore
    if ([...marks.keys()].every((j) => Math.abs(at - j) >= 3)) marks.set(at, initials(name));
  const points = view.points.map((p, i) => {
    const mark = marks.get(i);
    return { ...p, game: legend.indexOf(hours[i].top) + 1 || 5, ...(mark ? { initial: mark } : {}) }; // prettier-ignore
  });
  return { ...view, points, games: legend.map((name, i) => ({ name, colour: i + 1 })) };
}

/** Games hour by day: a row a day, the busiest hour ringed, Saturday's evening still to come. */
function hourByDay() {
  const peak = peakOf(EVENT, "games");
  const days = DAYS.map((day) => ({
    day_text: day,
    cells: Array.from({ length: 24 }, (_, hour) => {
      const h = EVENT.find((e) => e.day === day && e.hour === hour);
      if (h === undefined)
        return { level: 0, state: day === "Sat" && hour > 18 ? "ahead" : "none" };
      return {
        level: Math.round((10 * h.games) / peak.games),
        state: h === peak ? "peak" : "past",
      };
    }),
  }));
  return { metric: "games", type: "hour_by_day", label: "Games · hour by day", meta: `busiest ${peak.day} ${peak.time_text}`, scale: [], points: [], days }; // prettier-ignore
}

/** Top games with each one's most players at once: hours × players (#987). */
const TOP_GAMES = {
  widget: "top_games", template: null, embed: null, dwell_seconds: 3600, stale_after_seconds: null,
  view: {
    ...SAMPLE.top_games, qr: null, stale: false, empty: false,
    games: SAMPLE.top_games.games.map((g, i) => ({ ...g, peak_players: Math.max(2, 24 - 2 * i) })),
  },
}; // prettier-ignore

/** Each box of the Dashboard a form and metric of its own; the Pulse's hero and rail two more. */
const BOXES = {
  "dashboard-graphs": {
    hero: () => widget(area(EVENT, "in_voice", "In voice · whole event", 4)),
    online: () => widget(byGame(LAST_DAY, 4)),
    voice: () => widget(bars(LAST_DAY, "games", "Games · 24 h", 4)),
    top_games: () => TOP_GAMES,
    right_now: () => widget(hourByDay()),
    rail: () => widget(bars(EVENT, "messages", "Chat · 50 h", 4)),
  },
  "pulse-graphs": {
    hero: () => widget(hourByDay()),
    rail: () => widget(area(EVENT, "online", "Online · whole event", 4)),
  },
  // Two charts turning in the hero, so its foot (the bar and two dots) shows under the first.
  "pulse-chart-hero": {
    hero: () => [
      widget(bars(LAST_DAY, "online", "Online · 24 h", 8)),
      widget(bars(LAST_DAY, "messages", "Chat · 24 h", 8)),
    ],
  },
};

/** The server's state with the boxes of `view` each held on its one graph. */
function withGraphs(view) {
  return (s) => {
    const boxes = BOXES[view];
    const placed = new Map(s.layout.regions.map((r) => [r.id, r]));
    const rail = s.regions.find((r) => r.id === "rail");
    if (rail === undefined || !Object.keys(boxes).every((id) => placed.has(id)))
      throw new Error(`the demo zone is not on ${view}'s layout`);
    // A box handed a list turns through it from the state's time on, its first turn shown.
    const drawn = Object.entries(boxes).map(([id, make]) => {
      const made = make();
      const widgets = Array.isArray(made) ? made : [made];
      return {
        ...rail, id, role: id === "hero" || id === "rail" ? id : null, area: placed.get(id).area,
        rotation: "sequence", idle: "logo", idle_view: null, claim: null, widgets, order: widgets.map((_, i) => i),
        ...(widgets.length > 1 ? { indicator: "line", cycle_started_at: s.time } : {}),
      };
    }); // prettier-ignore
    const rest = s.regions.filter((r) => !(r.id in boxes));
    return { ...s, regions: [...rest, ...drawn] };
  };
}

export const GRAPH_HANDS = Object.fromEntries(
  GRAPH_VIEWS.map(([view]) => [view, withGraphs(view)]),
);
/** What each view draws before its shot: the hour by day, the last form to fill its box. */
export const GRAPH_DRAWN = {
  ...Object.fromEntries(
    GRAPH_VIEWS.map(([view]) => [view, ".lanstage-widget__heat .lanstage-widget__cell--peak"]),
  ),
  "pulse-chart-hero": ".lanstage-region--hero > .lanstage-rotation .lanstage-rotation__bar",
};
