/**
 * One widget once a screen (contracts/screen.md, The pool, Variety; #923 D11): after the hero's
 * own rule (turns.ts, onePlace), the other boxes are taken larger first, then in the layout's
 * order; a box whose turn shows a widget a box before it shows goes on to its next turn that none
 * shows, of another kind than its own previous turn where it can, else to its idle choice. On the
 * screen's clock from the state alone, so every screen of a zone agrees. A box still in the turn
 * it started (`fixed`, screen.ts) keeps it and goes first (#977): the others place around it, so
 * no box changes mid-turn because another box turned.
 */
import { idleOf } from "./idle.js";
import type { Shown } from "./idle.js";
import { orderAt, positionOf, shownAt } from "./rotation.js";
import type { Region, ScreenState } from "./state.js";
import type { Choice } from "./turns.js";
import { identity, liveView } from "./widget.js";

/** The pool's kinds, as src/compose/pool.ts has them (test/player-pool-place.test.ts). */
export const KINDS: Readonly<Record<string, string>> = {
  countdown: "schedule",
  agenda_timeline: "schedule",
  agenda_now: "schedule",
  food_status: "food",
  leaderboard: "tournament",
  bracket: "tournament",
  tournament_progress: "tournament",
  finalist_cards: "tournament",
  player_spotlight: "tournament",
  stat_highlight: "tournament",
  rivalry: "tournament",
  climber: "tournament",
  session_recap: "tournament",
  best_moments: "tournament",
  now_playing: "games",
  top_games: "games",
  hot_game: "games",
  finals: "tournament",
  stats: "people",
  activity_graph: "people",
  voice_rooms: "people",
  today_numbers: "people",
  photo: "media",
  playlist: "media",
};

const turnOf = (c: Choice | undefined): number | null => {
  if (typeof c !== "object" || c === null) return null;
  const turn = c.key.slice(0, c.key.indexOf(":"));
  return /^\d+$/.test(turn) ? Number(turn) : null;
};

/** The boxes in the order they pick: the hero, then the larger, then the layout's order. */
export function priority(regions: readonly Region[]): number[] {
  const size = (r: Region) => r.area.columns * r.area.rows;
  return regions
    .map((r, i) => i)
    .sort((a, b) => {
      const ra = regions[a] as Region;
      const rb = regions[b] as Region;
      return (
        Number(rb.role === "hero") - Number(ra.role === "hero") || size(rb) - size(ra) || a - b
      );
    });
}

export function placedOnce(
  regions: readonly Region[],
  choices: readonly Choice[],
  state: ScreenState,
  turn: (r: Region, index: number) => Choice,
  now: number,
  fixed: ReadonlySet<number> = new Set(),
): Choice[] {
  const out = [...choices];
  // A pool widget by its content: two photos of the wall differ, two of one source do not.
  const shown = new Set<string>();
  const same = (type: string, view: Record<string, unknown>) => `${type}:${identity(type, view)}`;
  // Standings are one source per tournament (#1495, D9), apart only when both name one: Moments'
  // name none, so they repeat any tournament's, and any tournament's repeat them (#1514; turns.ts,
  // sameSource).
  const taken = (type: string, view: Record<string, unknown>): boolean => {
    if (shown.has(same(type, view))) return true;
    if (type !== "leaderboard") return false;
    if (identity(type, view) !== "") return shown.has("leaderboard:");
    return [...shown].some((k) => k.startsWith("leaderboard:"));
  };
  const boxes = (r: Region) => r.role !== "full" && r.role !== "overlay";
  const hold = (i: number) => {
    const c = out[i];
    const r = regions[i];
    if (typeof c === "object" && c !== null && r !== undefined && boxes(r))
      shown.add(same(c.type, c.view));
  };
  for (const i of fixed) hold(i);
  // A claim cannot go on to a next turn, so it holds its place before any turn picks, as a box
  // still in its turn does; one that repeats such a box shows its rotation as the clock has it
  // meanwhile, and its claim once that turn ends (#1514), as in the hero, nowhere else (turns.ts).
  const claims = out.flatMap((c, i) => (typeof c === "object" && c?.key.startsWith("claim:") === true && !fixed.has(i) ? [i] : [])); // prettier-ignore
  const kept = claims.filter((i) => {
    const c = out[i] as Shown;
    const r = regions[i];
    if (r === undefined || !boxes(r) || !taken(c.type, c.view)) return true;
    // Placed below like any turn, so it too moves on from what a box before it shows.
    const at = shownAt(r, state.zone?.key ?? "", now).index;
    out[i] = (at === null ? null : turn(r, at)) ?? idleOf(r, state);
    return false;
  });
  for (const i of kept) hold(i);
  for (const i of priority(regions)) {
    const r = regions[i] as Region;
    const c = out[i];
    if (fixed.has(i) || typeof c !== "object" || c === null || !boxes(r)) continue;
    const at = turnOf(c);
    if (KINDS[c.type] === undefined) continue;
    // An idle choice showing what a box before it shows (the next item's countdown) is the logo.
    if (at === null && c.key.startsWith("idle:") && taken(c.type, c.view)) {
      out[i] = idleOf({ ...r, idle: "logo" }, state);
      continue;
    }
    if (at === null || !taken(c.type, c.view)) {
      shown.add(same(c.type, c.view));
      continue;
    }
    const pos = positionOf(r, at, now);
    const order = orderAt(r, now);
    const cycle = pos === -1 ? [...order] : [...order.slice(pos + 1), ...order.slice(0, pos)];
    // A turn outside the order has no turn before it; order[len - 2] would be an arbitrary one.
    const before = pos === -1 ? undefined : order[(pos - 1 + order.length) % order.length];
    const lastKind = before === undefined ? undefined : KINDS[r.widgets[before]?.widget ?? ""];
    // As the box would draw it: a playlist has moved on to `next_item` by itself (turns.ts).
    const free = cycle.filter((j) => {
      const w = r.widgets[j];
      if (w === undefined) return false;
      return !taken(w.widget, liveView(w.widget, w.view, now, state.tenant.time_zone));
    });
    const next =
      free.find((j) => KINDS[r.widgets[j]?.widget ?? ""] !== lastKind || lastKind === undefined) ??
      free[0];
    const picked = next === undefined ? null : turn(r, next);
    const idle = idleOf(r, state);
    // Its idle countdown may be what a box before it shows, like an idle choice above.
    const repeats = typeof idle === "object" && idle !== null && taken(idle.type, idle.view);
    out[i] = picked ?? (repeats ? idleOf({ ...r, idle: "logo" }, state) : idle);
    const placed = out[i];
    if (typeof placed === "object" && placed !== null) shown.add(same(placed.type, placed.view));
  }
  return out;
}
