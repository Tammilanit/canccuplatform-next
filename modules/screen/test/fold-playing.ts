/**
 * Playing now's table of states (#1566; player-playing-table.browser.test.ts): named games, the
 * server's "Other games" with or without games it never listed (`game_count`), short and long
 * names, with and without who plays, as compose sends the view (compose/bot-live.ts, playingView).
 */
import { POOL_NOW } from "./pool-facts.js";
import { stateIn } from "./fold-table.js";
import type { Box, Case } from "./fold-table.js";

export const NOW = POOL_NOW.getTime();
const TIME = new Date(NOW).toISOString();

const SHORT = ["Demo Chess", "Demo Racer", "Demo Puzzle", "Demo Arena"];
const LONG = [
  "Demo Game Cup Edition: Remastered Collector's Bundle",
  "The Very Long Demo Strategy Game of the Northern Kingdoms",
  "Demo Racer Turbo Championship Season Pass",
];
const NICKS = ["Demo Player", "Another Player", "Third Player", "Fourth"];

export interface Dims {
  games: number;
  others: "none" | "players" | "unlisted";
  long: boolean;
  who: boolean;
}

export function playingCase(d: Dims): Omit<Case, "state"> & { view: Record<string, unknown> } {
  const names = d.long ? LONG : SHORT;
  const games = Array.from({ length: d.games }, (_, i) => ({
    game_id: `g_${String(i)}`,
    name: `${names[i % names.length] ?? ""} ${String(i + 1)}`,
    players: 30 - 2 * i,
    ...(d.who ? { names: NICKS.slice(0, 1 + (i % NICKS.length)) } : {}),
  }));
  const others =
    d.others === "none" ? null : { players: 7, ...(d.others === "unlisted" ? { game_count: 3 } : {}) }; // prettier-ignore
  const view = { available: true, games, ...(others === null ? {} : { others }) };
  const key = `${String(d.games)} games, ${d.others === "none" ? "no others" : d.others === "players" ? "others" : "others with 3 unlisted"}, ${d.long ? "long" : "short"} names, ${d.who ? "who plays" : "no names"}`; // prettier-ignore
  const expect = { games: games.map(({ name, players }) => ({ name, players })), others: others?.players ?? null, unlisted: others?.game_count ?? 0 }; // prettier-ignore
  return { key, view, expect };
}

/** Every combination of the table's dimensions. */
export const ALL: Dims[] = [1, 3, 6, 12].flatMap((games) =>
  (["none", "players", "unlisted"] as const).flatMap((others) =>
    [false, true].flatMap((long) => [false, true].map((who) => ({ games, others, long, who }))),
  ),
);

/** The cases in `box`. */
export const casesIn = (box: Box, dims: readonly Dims[]): Case[] =>
  dims.map((d) => {
    const { key, view, expect } = playingCase(d);
    return { key, expect, state: stateIn(box, "now_playing", view, TIME) };
  });

/** Ten states spread over the table, the same each run, for the other themes. */
export const SAMPLE = Array.from({ length: 10 }, (_, i) => ALL[(i * 7 + 3) % ALL.length] as Dims);
