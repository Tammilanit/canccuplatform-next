/**
 * The run of show's table of states (#1566; player-run-of-show-table.browser.test.ts): each
 * combination of its dimensions as compose sends the view, with what the checks expect of it.
 */
import { POOL_NOW } from "./pool-facts.js";
import { stateIn } from "./fold-table.js";
import type { Box, Case } from "./fold-table.js";

/** On a Next page (run-of-show.ts: Next 12 s, then Hours 10 s, on the zone's clock). */
export const NOW = POOL_NOW.getTime() + ((22_000 - (POOL_NOW.getTime() % 22_000)) % 22_000) + 500;
const TIME = new Date(NOW).toISOString();
const clock = (ms: number) => new Date(ms).toISOString().slice(11, 16);

const SHORT = ["Dinner", "Pub quiz", "Board games", "Movie night", "Breakfast", "Warm-up"];
const LONG = [
  "Demo Game Cup, semis: the winners of the upper bracket meet the lower bracket's best",
  "Speedrun showcase with commentary from the stage and questions from the hall",
  "Board games corner, with the café's whole collection and the crew's own favourites",
];

interface Item {
  name: string;
  state: string;
  at: number;
  delay?: number;
}

const row = (i: number, { name, state, at, delay = 0 }: Item) => ({
  id: `it_${String(i)}`,
  name,
  state,
  state_text: (state[0]?.toUpperCase() ?? "") + state.slice(1),
  starts_text: clock(at),
  ends_text: clock(at + 50 * 60_000),
  starts_at: new Date(at).toISOString(),
  ends_at: new Date(at + 50 * 60_000).toISOString(),
  delay_minutes: delay,
  location: "Café",
  kind: "activity",
});

export interface Dims {
  now: number;
  delayed: boolean;
  midnight: boolean;
  later: number;
  long: boolean;
  paged: boolean;
  /** No item comes next: only the night's last items run (`later` `[]`), and so no card. */
  last?: boolean;
  /** A session cancelled a moment ago, its row struck through first in `items` (#1495, E8). */
  struck?: boolean;
}

const MIN = 60_000;

export function agendaCase(d: Dims): Omit<Case, "state"> & { view: Record<string, unknown> } {
  const names = d.long ? LONG : SHORT;
  const name = (i: number) => `${names[i % names.length] ?? ""} ${String(i + 1)}`;
  const now: Item[] = Array.from({ length: d.now }, (_, i) => ({ name: name(i), state: "now", at: NOW - (30 - 10 * i) * MIN })); // prettier-ignore
  // The stack's semis, delayed (#1436): "in 1 h 14 min" and "+15 min" on the card.
  const next: Item = d.delayed
    ? { name: name(4), state: "delayed", at: NOW + 74 * MIN, delay: 15 }
    : { name: name(4), state: "next", at: NOW + 12 * MIN };
  // After midnight: the evening's 18:00 and the next morning, from 06:00 (UTC, the zone's).
  const from = d.midnight ? Date.parse("2026-03-15T06:00:00Z") : next.at + 20 * MIN;
  const later = Array.from({ length: d.last ? 0 : d.later }, (_, i) => ({ name: name(5 + i), state: "next", at: from + 20 * i * MIN })); // prettier-ignore
  const hours = { items: [], empty: false, page: "Hours", pages: [{ state: "off" }, { state: "on" }] }; // prettier-ignore
  const view = {
    title: "Run of show",
    items: [
      ...(d.struck ? [{ name: name(3), state: "cancelled", at: NOW + 5 * MIN }] : []),
      ...now,
      ...(d.last ? [] : [next]),
    ].map((it, i) => row(i, it)),
    later: later.map((it, i) => row(10 + i, it)),
    ...(d.paged ? { heading: "Run of show", page: "Next", pages: [{ state: "on" }, { state: "off" }], hours } : {}), // prettier-ignore
  };
  if (d.last) {
    const key = `${String(d.now)} now${d.struck ? ", a struck row" : ""}, nothing next, ${d.long ? "long" : "short"} names, ${d.paged ? "footer" : "no footer"}`; // prettier-ignore
    return { key, view, expect: { now: now.map((n) => n.name), next: null } };
  }
  const key = `${String(d.now)} now, ${d.delayed ? "delayed" : "on time"}, ${d.midnight ? "after midnight" : "today"}, ${String(d.later)} later, ${d.long ? "long" : "short"} names, ${d.paged ? "footer" : "no footer"}`; // prettier-ignore
  return { key, view, expect: { now: now.map((n) => n.name), next: next.name } };
}

/** Every combination of the table's dimensions. */
export const ALL: Dims[] = [0, 1, 2, 3].flatMap((now) =>
  [false, true].flatMap((delayed) =>
    [false, true].flatMap((midnight) =>
      [1, 6, 12].flatMap((later) =>
        [false, true].flatMap((long) =>
          [false, true].map((paged) => ({ now, delayed, midnight, later, long, paged })),
        ),
      ),
    ),
  ),
);

/** The night's last items with nothing after them: 1–3 running now, a struck row or none. */
export const LAST: Dims[] = [1, 2, 3].flatMap((now) =>
  [false, true].flatMap((struck) =>
    [false, true].flatMap(
      (long) =>
      [false, true].map((paged) => ({ now, delayed: false, midnight: false, later: 0, long, paged, last: true, struck })), // prettier-ignore
    ),
  ),
);

/** The cases in `box`: each state's widget moved into it. */
export const casesIn = (box: Box, dims: readonly Dims[]): Case[] =>
  dims.map((d) => {
    const { key, view, expect } = agendaCase(d);
    return { key, expect, state: stateIn(box, "agenda_now", view, TIME) };
  });

/** Ten states spread over the table, the same each run, for the other themes. */
export const SAMPLE = Array.from({ length: 10 }, (_, i) => ALL[(i * 37 + 5) % ALL.length] as Dims);
