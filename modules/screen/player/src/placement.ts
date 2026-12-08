/**
 * Where each box's turn goes on a tick (#977): a box keeps what it chose for the clock's turn
 * until that turn ends, the others are placed around it, and the choreographer paces the changes
 * only after placement. Before, the boxes were deduped anew each second, so a box changed
 * mid-turn whenever another turned, and the same widget showed in two boxes during fades.
 */
import type { Shown } from "./idle.js";
import { paced } from "./pacing.js";
import type { Region, ScreenState } from "./state.js";
import { heldShown, joinedShown, turnIndexOf } from "./turns.js";
import type { Choice } from "./turns.js";

/** A drawn box as placement reads it. */
export interface Placed {
  state: Region;
  shown: Shown | null;
  /** When the clock's turn ends that the box chose what it shows for. */
  turnEnd: number;
}

/**
 * The turn a box keeps: while the clock's turn it chose for is still on, a rotation's turn stays,
 * with its fresh view, unless a claim comes or goes or the turn left the rotation.
 */
function keptTurn(
  d: Placed,
  chosen: Choice,
  turnEnd: number,
  state: ScreenState,
  now: number,
): Choice | undefined {
  const s = d.shown;
  if (s === null || d.turnEnd !== turnEnd || turnIndexOf(s) === null) return undefined;
  if (typeof chosen !== "object" || chosen === null || chosen.key.startsWith("claim:"))
    return undefined;
  return heldShown(d.state, s, state, now);
}

/**
 * What each box shows: `chosen` is each box's own choice, `turnEnds` when its clock's turn ends,
 * and `release` the choreographer, given the boxes that would change, naming the one it lets go.
 */
export function placedShown(
  boxes: readonly Placed[],
  chosen: readonly Choice[],
  turnEnds: readonly number[],
  state: ScreenState,
  now: number,
  release: (changing: string[]) => string | null,
): Choice[] {
  const regions = boxes.map((d) => d.state);
  const base: Choice[] = chosen.map(
    (c, i) => keptTurn(boxes[i] as Placed, c, turnEnds[i] ?? Number.NaN, state, now) ?? c,
  );
  const fixed = new Set(base.flatMap((c, i) => (c === chosen[i] ? [] : [i])));
  let shown = joinedShown(regions, base, state, now, fixed);
  // What each box would show were its change let through, for the choreographer to pace.
  const released = release(boxes.flatMap((d, i) => (paced(d.shown, shown[i]) ? [d.state.id] : [])));
  // A change the choreographer holds back keeps the box on its turn, with that turn's fresh
  // view, and the others place around it again, so a held box is never also shown elsewhere;
  // the hero and the rail are then joined on what the boxes show.
  const tried = new Set<number>();
  for (;;) {
    const hold = boxes.flatMap((d, i) =>
      !fixed.has(i) && !tried.has(i) && paced(d.shown, shown[i]) && released !== d.state.id
        ? [i]
        : [],
    );
    if (hold.length === 0) return shown;
    for (const i of hold) {
      tried.add(i);
      const d = boxes[i] as Placed;
      const held = d.shown === null ? undefined : heldShown(d.state, d.shown, state, now);
      if (held === undefined) continue;
      base[i] = held;
      fixed.add(i);
    }
    shown = joinedShown(regions, base, state, now, fixed);
  }
}
