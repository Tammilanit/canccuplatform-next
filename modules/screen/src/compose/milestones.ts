/**
 * The `milestone` widget (contracts/screen.md, Milestones; docs/design/widgets.md; #919): a round
 * number the event's counts reached, "200 online", "1,000 hours played", "30 in voice" or "20 of
 * us in Demo Racer" (#1497, U8 A), shown as a card for 5 minutes from the moment a compose first
 * saw it. Each mark is kept per event in `screen_milestones` when first reached, so it is fired
 * once per event: a count that dips and comes back, the bot's statistics reset, a restart or
 * another container never fires it again. Once per kind, not per game: a second game reaching a
 * number another game reached already is not cheered again, so each number stays special. Counts
 * only, never who; a game's mark keeps the game's name for its card.
 */
import type { SqlClient } from "@lanstage/kit";
import { DEFAULT_TIMES, milestoneHoldMs } from "./times.js";
import { count, words } from "./words.js";
import type { Say } from "./words.js";

export type MilestoneKind = "online" | "hours" | "in_voice" | "game";
export const MILESTONE_KINDS: readonly MilestoneKind[] = ["online", "hours", "in_voice", "game"];

/**
 * How long a reached mark holds its card (widgets.md: "stays 5 minutes") unless the event sets
 * its `milestone_minutes` (times.ts, `milestoneHoldMs`).
 */
export const MILESTONE_HOLD_MS = milestoneHoldMs(DEFAULT_TIMES);

// Round numbers are what people cheer (step 9 brief, U8); a LAN of fifty is already a crowd.
export const ONLINE_MARKS = [50, 100, 150, 200, 250, 300, 400, 500, 750, 1000, 1500, 2000];
export const HOURS_MARKS = [100, 250, 500, 1000, 2500, 5000, 10_000, 25_000, 50_000, 100_000];
// A room of ten talking, and one game ten play at once, is already a moment at a LAN (#1497).
export const IN_VOICE_MARKS = [10, 20, 30, 50, 75, 100, 150, 200, 300, 500];
export const GAME_MARKS = [10, 20, 30, 50, 75, 100, 150, 200, 300, 500];

const MARKS: Record<MilestoneKind, readonly number[]> = {
  online: ONLINE_MARKS,
  hours: HOURS_MARKS,
  in_voice: IN_VOICE_MARKS,
  game: GAME_MARKS,
};

/** What the number counts, under it: a game's names the game. */
export const milestoneLabel = (kind: MilestoneKind, subject: string | null, say: Say = words()): string =>
  kind === "game" ? (subject === null ? say("milestone.label.one_game") : say("milestone.label.game", { game: subject })) : say(`milestone.label.${kind}`); // prettier-ignore

/** The kinds the event left on: each its own switch on Settings → Screens, on by default. */
export function milestoneKindsOf(
  get: (key: string, fallback: boolean) => unknown,
): Set<MilestoneKind> {
  // prettier-ignore
  return new Set(MILESTONE_KINDS.filter((k) => get(`milestone_${k}`, true) !== false));
}

/**
 * The counts a milestone reads: members online now, player-hours since the reset, people in
 * voice now, and the game with the most players now; null (or absent) for none or switched off.
 */
export interface MilestoneCounts {
  online: number | null;
  hours: number | null;
  in_voice?: number | null;
  game?: { name: string; players: number } | null;
}

export interface Mark {
  kind: MilestoneKind;
  value: number;
  /** The game's name of a `game` mark, else null. */
  subject?: string | null;
}

export interface Reached extends Mark {
  reached_at: number;
}

/** The mark after `value`, or null past the last (the full screen's "the next mark", #1184). */
export const nextMark = (kind: MilestoneKind, value: number): number | null =>
  MARKS[kind].find((m) => m > value) ?? null;

/** Every mark at or under each count. */
export function crossedMarks(counts: MilestoneCounts): Mark[] {
  const game = counts.game ?? null;
  const all: [MilestoneKind, number | null | undefined, string | null][] = [
    ["online", counts.online, null],
    ["hours", counts.hours, null],
    ["in_voice", counts.in_voice, null],
    ["game", game?.players, game?.name ?? null],
  ];
  return all.flatMap(
    ([kind, count, subject]) =>
    count == null ? [] : MARKS[kind].filter((m) => m <= count).map((value) => ({ kind, value, ...(subject === null ? {} : { subject }) })), // prettier-ignore
  );
}

const ROW = (r: Record<string, unknown>): Reached => ({
  kind: r.kind as MilestoneKind,
  value: r.value as number,
  subject: typeof r.subject === "string" ? r.subject : null,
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
      `INSERT INTO screen_milestones (kind, value, subject, reached_at)
       SELECT kind, value, subject, $4 FROM unnest($1::text[], $2::int[], $3::text[]) AS m(kind, value, subject)
       ON CONFLICT DO NOTHING`,
      [marks.map((m) => m.kind), marks.map((m) => m.value), marks.map((m) => m.subject ?? null), new Date(nowMs)], // prettier-ignore
    );
  }
  const { rows } = await c.query(
    `SELECT kind, value, subject, reached_at FROM screen_milestones WHERE reached_at > $1
     ORDER BY reached_at, kind, value`,
    [new Date(nowMs - holdMs)],
  );
  return rows.map(ROW);
}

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
  const valueText = count(top.value);
  const label = milestoneLabel(top.kind, top.subject ?? null);
  return {
    view: {
      kind: top.kind,
      value: top.value,
      value_text: valueText,
      label,
      text: `${valueText} ${label}`,
      // A game's name, for the card's words in the zone's language (milestone-full.ts, cardIn).
      ...(top.kind === "game" && top.subject != null ? { subject: top.subject } : {}),
      reached_at: new Date(top.reached_at).toISOString(),
      until: new Date(until).toISOString(),
    },
    changesAt: until,
  };
}
