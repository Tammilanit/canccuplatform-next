/**
 * An airtime override as Moments stores it and as the events carry it (events.md, Screen
 * overrides; screen.md, claims): air.ts sends one per moment and zone.
 */
import { overrideHints } from "./announce/chain.js";
import type { SentOverride } from "./arbiter.js";
import type { MomentRow } from "./store.js";

export interface Sent extends SentOverride {
  steps: Record<string, unknown>[] | null;
  starts_at: string;
}

/** When an override sent with steps has played them all (contracts/screen.md, `steps`); else null. */
export function stepsEnd(s: Pick<Sent, "steps" | "starts_at">): number | null {
  if (s.steps === null) return null;
  return Date.parse(s.starts_at) + s.steps.reduce((t, x) => t + Number(x.duration_ms), 0);
}

/**
 * Still playing the round it was sent with (rule 6): the slot ends no later than the steps do. A
 * renewal that lengthens it past them sends its own card again (rule 5), as the last step would
 * otherwise stay in the hero past the round, an ended moment's card perhaps.
 */
export function inRound(roundEnd: number | null | undefined, endsAt: Date | null): boolean {
  return (
    roundEnd !== null && roundEnd !== undefined && (endsAt === null || endsAt.getTime() <= roundEnd)
  );
}

/** The Override as the events carry it (events.md, Screen overrides; screen.md, claims). */
export function wire(m: MomentRow, s: Sent): Record<string, unknown> {
  return {
    id: s.id,
    kind: s.kind,
    zones: s.zones,
    rank: s.rank,
    template: s.template,
    content: s.content,
    regions: s.regions,
    // From the chain this zone is granted: one held in the rail asks for no hero share.
    ...overrideHints({ template: s.template, content: s.content, regions: s.regions }),
    // One place at a time (#787 D7): the food box leaves the zone's other regions while a pizza
    // moment holds the hero, as it would repeat the moment.
    ...(m.rule_id === "pizza" ? { covers: ["food_status"] } : {}),
    expires_at: s.expires_at,
    source: m.source,
    // Screen keeps the emergency's own, its all-clear too, while Moments is off (#745).
    origin: m.origin,
    effect: m.effect,
    sound: null,
    steps: s.steps,
    on_end: "resume",
    starts_at: s.starts_at,
    ends_at: null,
  };
}
