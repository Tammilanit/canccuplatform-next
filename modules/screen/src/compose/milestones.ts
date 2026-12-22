/**
 * The `milestone` widget (contracts/screen.md, Milestones; docs/design/widgets.md; #919): a round
 * number the event's counts reached, "200 online" or "1,000 hours played", shown as a card for 5
 * minutes from the moment a compose first saw it. Each mark is kept per event in
 * `screen_milestones` when first reached, so it is fired once per event: a count that dips and
 * comes back, the bot's statistics reset, a restart or another container never fires it again.
 * Counts only, never who.
 */
import type { SqlClient } from "@lanstage/kit";
import { DEFAULT_TIMES, milestoneHoldMs } from "./times.js";

export type MilestoneKind = "online" | "hours";

/**
 * How long a reached mark holds its card (widgets.md: "stays 5 minutes") unless the event sets
 * its `milestone_minutes` (times.ts, `milestoneHoldMs`).
 */
export const MILESTONE_HOLD_MS = milestoneHoldMs(DEFAULT_TIMES);

// Round numbers are what people cheer (step 9 brief, U8); a LAN of fifty is already a crowd.
export const ONLINE_MARKS = [50, 100, 150, 200, 250, 300, 400, 500, 750, 1000, 1500, 2000];
export const HOURS_MARKS = [100, 250, 500, 1000, 2500, 5000, 10_000, 25_000, 50_000, 100_000];

const MARKS: Record<MilestoneKind, readonly number[]> = {
  online: ONLINE_MARKS,
  hours: HOURS_MARKS,
};
const LABELS: Record<MilestoneKind, string> = { online: "online", hours: "hours played" };

/** The counts a milestone reads: members online now, and player-hours since the reset. */
export interface MilestoneCounts {
  online: number | null;
  hours: number | null;
}

export interface Mark {
  kind: MilestoneKind;
  value: number;
}

export interface Reached extends Mark {
  reached_at: number;
}

/** The mark after `value`, or null past the last (the full screen's "the next mark", #1184). */
export const nextMark = (kind: MilestoneKind, value: number): number | null =>
  MARKS[kind].find((m) => m > value) ?? null;

/** Every mark at or under each count. */
export function crossedMarks(counts: MilestoneCounts): Mark[] {
  return (["online", "hours"] as const).flatMap((kind) => {
    const count = counts[kind];
    return count === null ? [] : MARKS[kind].filter((m) => m <= count).map((value) => ({ kind, value })); // prettier-ignore
  });
}

const ROW = (r: Record<string, unknown>): Reached => ({
  kind: r.kind as MilestoneKind,
  value: r.value as number,
  reached_at: (r.reached_at as Date).getTime(),
});

/**
 * Keeps the marks the counts reach that the event never reached before, as reached at `nowMs`,
 * and answers the marks reached within the hold. One statement, so two containers composing at
 * once keep one row per mark, the first one's. A preview passes `write: false`: it only reads the
 * marks, so it never uses up one that no live screen showed (#960).
 */
export async function recordMilestones(
  c: SqlClient,
  counts: MilestoneCounts,
  nowMs: number,
  write = true,
  holdMs = MILESTONE_HOLD_MS,
): Promise<Reached[]> {
  const marks = crossedMarks(counts);
  if (write && marks.length > 0) {
    await c.query(
      `INSERT INTO screen_milestones (kind, value, reached_at)
       SELECT kind, value, $3 FROM unnest($1::text[], $2::int[]) AS m(kind, value)
       ON CONFLICT DO NOTHING`,
      [marks.map((m) => m.kind), marks.map((m) => m.value), new Date(nowMs)],
    );
  }
  const { rows } = await c.query(
    `SELECT kind, value, reached_at FROM screen_milestones WHERE reached_at > $1
     ORDER BY reached_at, kind, value`,
    [new Date(nowMs - holdMs)],
  );
  return rows.map(ROW);
}

const thousands = (n: number): string => n.toLocaleString("en-US");

/**
 * The card at `nowMs`: the newest mark reached within the hold, the highest of those reached at
 * once (a first read past three marks cheers the last). `changesAt`: its end, so the zone is
 * built again then.
 */
export function milestoneView(
  reached: readonly Reached[],
  nowMs: number,
  holdMs = MILESTONE_HOLD_MS,
): { view: Record<string, unknown> | null; changesAt: number | null } {
  const held = reached.filter((r) => r.reached_at <= nowMs && nowMs < r.reached_at + holdMs);
  const top = held.reduce<Reached | null>(
    (best, r) =>
      best === null ||
      r.reached_at > best.reached_at ||
      (r.reached_at === best.reached_at && r.value > best.value)
        ? r
        : best,
    null,
  );
  if (top === null) return { view: null, changesAt: null };
  const until = top.reached_at + holdMs;
  const valueText = thousands(top.value);
  return {
    view: {
      kind: top.kind,
      value: top.value,
      value_text: valueText,
      label: LABELS[top.kind],
      text: `${valueText} ${LABELS[top.kind]}`,
      reached_at: new Date(top.reached_at).toISOString(),
      until: new Date(until).toISOString(),
    },
    changesAt: until,
  };
}
