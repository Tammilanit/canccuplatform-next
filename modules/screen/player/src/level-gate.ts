/**
 * The level a screen draws changes only at a turn of the hero (#787 D13): a new level from the
 * hype waits for the hero's next turn, so the screen never changes its pace in the middle of an
 * item. Moments' band rule already keeps a change to once in 5 minutes. `none`, the venue's or
 * the device's reduced motion, applies at once, and so does leaving it.
 */
import type { Level } from "./motion.js";
import type { Region } from "./state.js";

/**
 * The longest wait (60 s) for a hero with no turn to wait for (a claim holds it), or a longer turn
 * of the hero's (#1491: the event's `hero_turn_seconds` or the zone's own may pass a minute).
 */
export const LEVEL_WAIT_MS = 60_000;

export class LevelGate {
  private shown: Level | null = null;
  private waiting: { level: Level; turn: string | null; until: number } | null = null;

  /**
   * The level to draw now; `turn` names the hero's turn as last drawn, null while it has none,
   * `turnMs` is its longest turn, so a change never lands in the middle of one, and `turnEnd`
   * when the turn on screen ends: a queue jump (a surge, a photo pop) holds one turn longer than
   * any rotation's, up to 300 s (#1541), and a change waits for its end too.
   */
  level(target: Level, turn: string | null, now: number, turnMs = 0, turnEnd = Number.NaN): Level {
    if (
      this.shown === null ||
      this.shown === target ||
      target === "none" ||
      this.shown === "none"
    ) {
      this.shown = target;
      this.waiting = null;
      return target;
    }
    if (this.waiting?.level !== target) {
      const held = Number.isFinite(turnEnd) ? turnEnd : 0;
      this.waiting = { level: target, turn, until: Math.max(now + Math.max(LEVEL_WAIT_MS, turnMs), held) }; // prettier-ignore
    }
    const w = this.waiting;
    if ((turn !== null && turn !== w.turn) || now >= w.until) {
      this.shown = target;
      this.waiting = null;
    }
    return this.shown;
  }
}

/**
 * The longest turn the region plays, for the gate's wait (#1491). Only `order` gets turns: a
 * widget kept in `widgets` but switched off, empty or a chip has a dwell yet never plays, and
 * graphs share their place's dwell (rotation.ts).
 */
export const longestTurnMs = (r: Region): number =>
  Math.max(0, ...r.order.map((i) => (r.widgets[i]?.dwell_seconds ?? 0) * 1000));
