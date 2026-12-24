/**
 * The paged lists' table of states (#1568; player-paged-table.browser.test.ts): Voice rooms and a
 * leaderboard, the lists the fit cascade gives columns, pages and "+N more" (fit-profiles.ts,
 * PAGED), from one row to more than three pages hold, short and long names, as compose sends them.
 */
import { POOL_NOW } from "./pool-facts.js";
import { poolEntry } from "./box-fill-kit.js";
import { stateIn } from "./fold-table.js";
import type { Box, Case } from "./fold-table.js";

type Json = Record<string, unknown>;

/** On the first of every count of pages (1, 2 or 3 turns of 8 s: fit-engine.ts, pageAt). */
export const NOW = POOL_NOW.getTime() - (POOL_NOW.getTime() % 48_000) + 500;
const TIME = new Date(NOW).toISOString();

const SHORT = ["Nova", "Kestrel", "Juno", "Pike", "Vega", "Orion", "Lyra", "Talon", "Ember"];
const LONG = [
  "The late-night strategy table by the window",
  "Demo Game Cup lower bracket, second stage",
  "Speedrun corner with commentary from the stage",
];

export interface Dims {
  widget: "voice_rooms" | "leaderboard";
  rows: number;
  long: boolean;
}

const ROOM = (poolEntry("voice_rooms", 1) as { view: { rooms: Json[] } }).view.rooms[0] ?? {};

export function pagedCase(d: Dims): Omit<Case, "state"> & { view: Json } {
  const names = Array.from({ length: d.rows }, (_, i) => {
    const pick = d.long ? LONG : SHORT;
    return `${pick[i % pick.length] ?? ""} ${String(i + 1)}`;
  });
  const view =
    d.widget === "voice_rooms"
      ? { rooms: names.map((name, i) => ({ ...ROOM, name, member_count: d.rows - i })) }
      : { title: "Cup standings", rows: names.map((name, i) => ({ rank: String(i + 1), name, points: String(200 - i) })) }; // prettier-ignore
  const key = `${d.widget}, ${String(d.rows)} rows, ${d.long ? "long" : "short"} names`;
  return { key, view, expect: { names } };
}

/** Every combination of the table's dimensions: 90 rows are more than three pages hold anywhere. */
export const ALL: Dims[] = (["voice_rooms", "leaderboard"] as const).flatMap((widget) =>
  [1, 2, 3, 6, 12, 30, 90].flatMap((rows) => [false, true].map((long) => ({ widget, rows, long }))),
);

/** The cases in `box`. */
export const casesIn = (box: Box, dims: readonly Dims[]): Case[] =>
  dims.map((d) => {
    const { key, view, expect } = pagedCase(d);
    return { key, expect, state: stateIn(box, d.widget, view, TIME) };
  });

/** Ten states spread over the table, the same each run, for the other themes. */
export const SAMPLE = Array.from({ length: 10 }, (_, i) => ALL[(i * 11 + 3) % ALL.length] as Dims);
