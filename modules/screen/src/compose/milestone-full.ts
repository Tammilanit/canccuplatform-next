/**
 * A reached milestone opens full screen (#1184, decision 5; frames r5-03, r5-04): Screen's own
 * claim on the zone that lists the `milestone` widget, for the event's `milestone_full_seconds`
 * from when the mark was reached, the ticker kept; then the card plays in its box as before
 * (milestones.ts) for the rest of its 5 minutes. It ranks under Moments' spotlights and
 * announcements and the tournament's window (contracts/screen.md, The tournament's hero), so
 * during a tournament's peak frame it waits under it, its clock running.
 */
import { DEFAULT_HOLDS, drainView } from "./arc.js";
import type { Override } from "./claims.js";
import { milestoneLabel, nextMark } from "./milestones.js";
import type { MilestoneKind } from "./milestones.js";
import type { ZoneFacts } from "./widgets.js";
import { count, timeText, weekday, words } from "./words.js";
import type { ScreenKey } from "./words.js";

/** Over the rotation and the tournament outside its window (50), under a crew spotlight (70). */
export const MILESTONE_RANK = 60;
/** Under the number full screen; a game's names its game, as its card's label does (#1497). */
const FULL_LABELS: Record<MilestoneKind, ScreenKey | null> = {
  online: "milestone.full.online",
  hours: "milestone.full.hours",
  in_voice: "milestone.full.in_voice",
  game: null,
};

/** "23:07" in the event's time (no import of widgets.ts: a cycle). */
const clock = (ms: number, facts: ZoneFacts): string => timeText(ms, facts.timeZone, facts.lang);

/** The card's number and words in the zone's language: content.ts reads it once, in English. */
function cardIn(m: Record<string, unknown>, facts: ZoneFacts): Record<string, unknown> {
  if ((facts.lang ?? "en") === "en" || typeof m.value !== "number") return m;
  const subject = typeof m.subject === "string" ? m.subject : null;
  const value_text = count(m.value, facts.lang);
  const label = milestoneLabel(m.kind as MilestoneKind, subject, words(facts.lang));
  return { ...m, value_text, label, text: `${value_text} ${label}` };
}

/** The bot's statistics reset, when the doors opened (content.ts), or NaN. */
const doorsOf = (m: Record<string, unknown>): number =>
  typeof m.since === "string" ? Date.parse(m.since) : NaN;

/**
 * The card in its box after the full screen (r5-04): "reached 23:07 · since the doors" and a bar
 * draining over the rest of its 5 minutes; while the full screen holds, no bar of its own.
 */
export function milestoneBox(facts: ZoneFacts): Record<string, unknown> | null {
  if (facts.milestone == null) return null;
  const m = cardIn(facts.milestone, facts);
  const say = words(facts.lang);
  // The facts are loose JSON: an unreadable reached_at drops the line instead of throwing.
  const reached = Date.parse(String(m.reached_at));
  if (!Number.isFinite(reached)) return { ...m, reached_text: null, drain: null };
  const time = clock(reached, facts);
  const reached_text = Number.isFinite(doorsOf(m)) ? say("milestone.reached_doors", { time }) : say("milestone.reached", { time }); // prettier-ignore
  const from = reached + (facts.holds ?? DEFAULT_HOLDS).milestoneMs;
  const until = Date.parse(String(m.until));
  const boxed = facts.now.getTime() >= from && until > from;
  return { ...m, reached_text, drain: boxed ? drainView({ from, until }, "hold") : null }; // prettier-ignore
}

/** When the full screen ends, while it holds; else null. */
function fullUntil(facts: ZoneFacts): number | null {
  const reached = Date.parse(String(facts.milestone?.reached_at));
  const until = reached + (facts.holds ?? DEFAULT_HOLDS).milestoneMs;
  const now = facts.now.getTime();
  return Number.isFinite(reached) && reached <= now && now < until ? until : null;
}

/** The top game's tile: its hours since the doors, or its name alone without them (#1242). */
const topTile = (name: string, hours: unknown, facts: ZoneFacts) =>
  typeof hours === "number"
    ? { value: `${count(hours, facts.lang)} h`, label: words(facts.lang)("milestone.tile.top", { game: name }) } // prettier-ignore
    : { value: name, label: words(facts.lang)("milestone.tile.most_played") };

export function milestoneClaim(facts: ZoneFacts): Override | null {
  const until = fullUntil(facts);
  if (facts.milestone == null || until === null) return null;
  const m = cardIn(facts.milestone, facts);
  const say = words(facts.lang);
  const n = (v: number) => count(v, facts.lang);
  const kind = m.kind as MilestoneKind;
  const reached = String(m.reached_at);
  const next = nextMark(kind, Number(m.value));
  // A late presence count is an outage, not "now" (fresh.ts, #1514): the tile waits for a live one.
  const online = facts.botLate?.presence === undefined ? facts.stats?.online : undefined;
  const top = m.top_game as { name?: unknown; hours?: unknown } | null | undefined;
  const doors = doorsOf(m);
  const tiles = [
    ...(typeof top?.name === "string" ? [topTile(top.name, top.hours, facts)] : []),
    ...(typeof online === "number" ? [{ value: n(online), label: say("milestone.tile.online_now") }] : []), // prettier-ignore
    ...(next === null ? [] : [{ value: kind === "hours" ? `${n(next)} h` : n(next), label: say("milestone.tile.next_mark") }]), // prettier-ignore
  ];
  const at = clock(Date.parse(reached), facts);
  const reached_text = Number.isFinite(doors)
    ? say("milestone.doors_reached", { day: weekday(doors, facts.timeZone, facts.lang), time: clock(doors, facts), reached: at }) // prettier-ignore
    : say("milestone.reached", { time: at });
  const full_label = FULL_LABELS[kind];
  return {
    id: ["milestone", kind, String(m.value)].join(":"),
    kind: "takeover",
    zones: [],
    rank: MILESTONE_RANK,
    template: "milestone",
    content: {
      ...m,
      full: {
        kicker: say("milestone.kicker"),
        label: full_label === null ? m.label : say(full_label),
        reached_text,
        tiles: tiles.length === 0 ? null : tiles,
      },
      // The bar of its own minute (decision 3) and the celebration (effects, the player's fx.ts).
      drain: drainView({ from: Date.parse(reached), until }, "hold"),
      fx: { kinds: "fireworks-confetti-sparkles", from: reached },
      // It covers the header, so the view draws the date and the clock itself (#1240, r5-03).
      head_clock: true,
    },
    starts_at: reached,
    ends_at: null,
    regions: ["full"],
    expires_at: new Date(until).toISOString(),
    sound: null,
    steps: null,
    on_end: "resume",
    effect: null,
    hero_min_share: null,
    keep_ticker: true,
    source_module: "screen",
    source_ref: reached,
    covers: ["milestone"],
    origin: null,
  };
}

/** The zone's claims with a milestone's full screen among them while it holds. */
export function withMilestone(claims: Override[], facts: ZoneFacts): Override[] {
  const claim = milestoneClaim(facts);
  return claim === null ? claims : [...claims, claim];
}

/** When the full screen hands over to the box: the zone is built again then. */
export const milestoneTurn = (facts: ZoneFacts): number | null => fullUntil(facts);
