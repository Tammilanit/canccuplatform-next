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
import { nextMark } from "./milestones.js";
import type { MilestoneKind } from "./milestones.js";
import type { ZoneFacts } from "./widgets.js";

/** Over the rotation and the tournament outside its window (50), under a crew spotlight (70). */
export const MILESTONE_RANK = 60;
/** Under the number full screen; a game's names its game, as its card's label does (#1497). */
const FULL_LABELS: Record<MilestoneKind, string | null> = {
  online: "online at once",
  hours: "hours played together",
  in_voice: "in voice at once",
  game: null,
};
const thousands = (n: number) => n.toLocaleString("en-US");

/** "23:07", or "Fri 16:00" with the day, in the event's time (no import of widgets.ts: a cycle). */
function clock(ms: number, facts: ZoneFacts, day = false): string {
  const o: Intl.DateTimeFormatOptions = { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: facts.timeZone }; // prettier-ignore
  return new Intl.DateTimeFormat("en-GB", day ? { ...o, weekday: "short" } : o).format(ms).replace(",", ""); // prettier-ignore
}

/** The bot's statistics reset, when the doors opened (content.ts), or NaN. */
const doorsOf = (m: Record<string, unknown>): number =>
  typeof m.since === "string" ? Date.parse(m.since) : NaN;

/**
 * The card in its box after the full screen (r5-04): "reached 23:07 · since the doors" and a bar
 * draining over the rest of its 5 minutes; while the full screen holds, no bar of its own.
 */
export function milestoneBox(facts: ZoneFacts): Record<string, unknown> | null {
  const m = facts.milestone;
  if (m == null) return null;
  // The facts are loose JSON: an unreadable reached_at drops the line instead of throwing.
  const reached = Date.parse(String(m.reached_at));
  if (!Number.isFinite(reached)) return { ...m, reached_text: null, drain: null };
  const doors = Number.isFinite(doorsOf(m)) ? " · since the doors" : "";
  const from = reached + (facts.holds ?? DEFAULT_HOLDS).milestoneMs;
  const until = Date.parse(String(m.until));
  const boxed = facts.now.getTime() >= from && until > from;
  return { ...m, reached_text: `reached ${clock(reached, facts)}${doors}`, drain: boxed ? drainView({ from, until }, "hold") : null }; // prettier-ignore
}

/** When the full screen ends, while it holds; else null. */
function fullUntil(facts: ZoneFacts): number | null {
  const reached = Date.parse(String(facts.milestone?.reached_at));
  const until = reached + (facts.holds ?? DEFAULT_HOLDS).milestoneMs;
  const now = facts.now.getTime();
  return Number.isFinite(reached) && reached <= now && now < until ? until : null;
}

/** The top game's tile: its hours since the doors, or its name alone without them (#1242). */
const topTile = (name: string, hours: unknown) =>
  typeof hours === "number"
    ? { value: `${thousands(hours)} h`, label: `${name}, the most` }
    : { value: name, label: "the most played" };

export function milestoneClaim(facts: ZoneFacts): Override | null {
  const m = facts.milestone;
  const until = fullUntil(facts);
  if (m == null || until === null) return null;
  const kind = m.kind as MilestoneKind;
  const reached = String(m.reached_at);
  const next = nextMark(kind, Number(m.value));
  // A late presence count is an outage, not "now" (fresh.ts, #1514): the tile waits for a live one.
  const online = facts.botLate?.presence === undefined ? facts.stats?.online : undefined;
  const top = m.top_game as { name?: unknown; hours?: unknown } | null | undefined;
  const doors = doorsOf(m);
  const tiles = [
    ...(typeof top?.name === "string" ? [topTile(top.name, top.hours)] : []),
    ...(typeof online === "number" ? [{ value: thousands(online), label: "online now" }] : []),
    ...(next === null ? [] : [{ value: kind === "hours" ? `${thousands(next)} h` : thousands(next), label: "the next mark" }]), // prettier-ignore
  ];
  return {
    id: ["milestone", kind, String(m.value)].join(":"),
    kind: "takeover",
    zones: [],
    rank: MILESTONE_RANK,
    template: "milestone",
    content: {
      ...m,
      full: {
        kicker: "New record",
        label: FULL_LABELS[kind] ?? m.label,
        reached_text: `${Number.isFinite(doors) ? `since the doors opened ${clock(doors, facts, true)} · ` : ""}reached ${clock(Date.parse(reached), facts)}`, // prettier-ignore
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
