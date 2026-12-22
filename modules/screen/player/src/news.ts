/**
 * News takes the next turn of the box that turns first (contracts/screen.md, The pool, News;
 * #923 D10): for 90 s after a widget's `news_at`, unless a box already showed it then, the pool
 * box among those that hold it whose turn ends first after `news_at` plays it for its next turn,
 * and then goes on as the clock has it. Never a cut: it waits for a turn's end. Two news at once
 * go in the order they came, each to a box of its own.
 */
import { priority } from "./pool-place.js";
import { shownAt } from "./rotation.js";
import type { Region } from "./state.js";
import type { Choice } from "./turns.js";
import { times } from "./times.js";

/** How long a mark is news: the event's `news_seconds` (times.ts), as the server marks it. */
const newsMs = (): number => times().news_seconds * 1000;

const turnOf = (c: Choice | undefined): number | null => {
  if (typeof c !== "object" || c === null) return null;
  const turn = c.key.slice(0, c.key.indexOf(":"));
  return /^\d+$/.test(turn) ? Number(turn) : null;
};

export function newsTurns(
  regions: readonly Region[],
  choices: readonly Choice[],
  zone: string,
  now: number,
  turn: (r: Region, index: number) => Choice,
): Choice[] {
  const out = [...choices];
  const news = new Map<string, number>();
  for (const r of regions) {
    for (const w of r.widgets) {
      const at = typeof w.news_at === "string" ? Date.parse(w.news_at) : NaN;
      if (Number.isFinite(at) && now - at < newsMs() * 2) news.set(w.widget, at);
    }
  }
  const used = new Set<number>();
  const order = priority(regions);
  for (const [type, at] of [...news].sort((a, b) => a[1] - b[1])) {
    const onScreen = regions.some((r) => {
      const i = shownAt(r, zone, at).index;
      return i !== null && r.widgets[i]?.widget === type;
    });
    if (onScreen) continue;
    let best: { box: number; index: number; from: number } | null = null;
    for (const box of order) {
      const r = regions[box] as Region;
      if (used.has(box) || r.rotation !== "director") continue;
      const index = r.order.find((i) => r.widgets[i]?.widget === type);
      if (index === undefined) continue;
      const from = shownAt(r, zone, at).until;
      if (Number.isFinite(from) && (best === null || from < best.from)) best = { box, index, from };
    }
    if (best === null || best.from >= at + newsMs()) continue;
    used.add(best.box);
    const r = regions[best.box] as Region;
    const until = shownAt(r, zone, best.from).until;
    if (now >= best.from && now < until && turnOf(out[best.box]) !== null) {
      out[best.box] = turn(r, best.index);
    }
  }
  return out;
}
