/**
 * The engine's airtime pass (contracts/moments.md, The arbiter's rules; #777): for one zone,
 * under its hero row's lock, it reads the moments on the zone and their slots, runs the pure
 * scheduler (air-plan.ts), ends what it says ends, keeps each clock, and sends each moment's
 * override for that zone (`<id>.<zone>`, then `.2`, … after it was held back) as the plan wants
 * it. Every write and event goes in the caller's transaction (the kit's Outbox).
 */
import { overrideHints } from "./announce/chain.js";
import { isDeepStrictEqual } from "node:util";
import type { Outbox, SqlClient } from "@lanstage/kit";
import { adoptionOf, endOld, slotsEverywhere } from "./air-adopt.js";
import { drainOnZone } from "./air-drain.js";
import { planZone } from "./air-plan.js";
import type { SlotIn, SlotOut, ZonePlan } from "./air-plan.js";
import { patienceSeconds } from "./air-settings.js";
import type { AirSettings } from "./air-settings.js";
import {
  dropSlot,
  lockZone,
  newSlot,
  pause,
  placedOn,
  playedAt,
  resume,
  saveSlot,
  saveZone,
  slotsOf,
  slotsOn,
  syncExpiry,
  unplacedOn,
  zoneKnown,
} from "./air-store.js";
import type { SlotRow } from "./air-store.js";
import { overrideChanges, rankOn } from "./arbiter.js";
import type { SentOverride } from "./arbiter.js";
import { endOverride, liveOverrides, loadOrders, putOverride } from "./store.js";
import { condensedSteps, noteStepDown } from "./air-steps.js";
import type { Actor, MomentRow } from "./store.js";
import type { EndReason } from "./engine.js";

/** What a pass needs of the engine: its outbox, and an end on one zone that runs no pass. */
export interface PassEngine {
  outbox: Outbox;
  endHere(c: SqlClient, m: MomentRow, reason: EndReason, now: Date, zone: string): Promise<void>;
}

const onAir = (g: SlotRow["granted"]) => g === "hero" || g === "pass" || g === "down";

/** The running moments on `zone` that the scheduler places (every one but the emergency). */
async function momentsOn(c: SqlClient, zone: string): Promise<MomentRow[]> {
  const { rows } = await c.query(
    `SELECT * FROM moments WHERE ended_at IS NULL AND class <> 'emergency'
       AND (cardinality(zones) = 0 OR $1 = ANY (zones)) AND NOT ($1 = ANY (left_zones))
     ORDER BY starts_at, id`,
    [zone],
  );
  return rows as unknown as MomentRow[];
}

/**
 * Its on-air time on a new zone: a story round's planned length, else its TTL. Never from
 * `expires_at`, which `syncExpiry` moves to the stale time while it waits on another zone.
 */
const budgetOf = (m: MomentRow): number | null =>
  m.planned_ms !== null
    ? Math.max(1000, m.planned_ms)
    : m.ttl_seconds === null
      ? null
      : m.ttl_seconds * 1000;

/** When it goes stale: its class's time after it was fresh news, shortened by its own patience. */
export function staleAt(m: MomentRow, air: AirSettings): number {
  const fresh = (m.fresh_at ?? m.starts_at).getTime();
  return fresh + patienceSeconds(m, air) * 1000;
}

/** A story round's segment from its key, `story:<run>:<round>:<f?><segment>` (story/round.ts). */
function segmentOf(m: MomentRow): SlotIn["segment"] {
  const k =
    m.rule_id?.startsWith("story:") === true
      ? /^(story:.+:f?)(\d+)$/.exec(m.dedupe_key ?? "")
      : null;
  return k === null ? null : { round: k[1] as string, index: Number(k[2]) };
}

function slotIn(
  s: SlotRow,
  m: MomentRow,
  rank: number,
  air: AirSettings,
  placed: boolean,
  unplaced: ReadonlyMap<string, number>,
): SlotIn {
  return {
    moment_id: m.id,
    class: m.class,
    rank,
    chain: m.regions,
    origin: m.origin,
    rule_id: m.rule_id,
    segment: segmentOf(m),
    has_steps: m.steps !== null,
    shown: s.generation > 0,
    placed,
    unplaced_since: s.override_id === null ? null : (unplaced.get(s.override_id) ?? null),
    // The planner counts stale from `fresh_at` with the class's time; a shorter own patience moves it.
    fresh_at: staleAt(m, air) - air.stale_after_ms[m.class],
    queued_since: s.queued_since.getTime(),
    forward_at: s.forward_at?.getTime() ?? null,
    granted: s.granted,
    inside_of: s.inside_of,
    on_air_since: s.on_air_since?.getTime() ?? null,
    played_ms: s.played_ms,
    tenure_from_ms: s.tenure_from_ms,
    budget_ms: s.budget_ms,
  };
}

/** Runs the scheduler on `zone` and sends what changed. `skip`: the tick, which leaves a held zone. */
export async function passZone(
  c: SqlClient,
  engine: PassEngine,
  zone: string,
  now: Date,
  lock: "wait" | "skip" = "wait",
  actor: Actor | null = null,
  reason: EndReason = "cleared",
  requested: string | null = null,
): Promise<void> {
  // A zone Screen reports before its `screen.zone.saved` or after its removal: overrides sent
  // there would never end, as an end on a zone the moment does not cover returns early.
  if (!(await zoneKnown(c, zone))) return;
  let z0 = await lockZone(c, zone, lock);
  if (z0 === null) return;
  const { air, ...orders } = await loadOrders(c);
  // Ends change who is live, so the plan is made again after them; each round ends at least one.
  const own = new Set<string>();
  const seen = await placedOn(c, zone);
  const unplaced = await unplacedOn(c, zone);
  const adopted = new Map<string, MomentRow>();
  // A round that ended something plans again with the new holder already set, so the condensed
  // round it just made goes on into the next one (rule 6).
  let carried: ZonePlan["condensed"] = null;
  for (let round = 0; round < 50; round += 1) {
    const moments = new Map((await momentsOn(c, zone)).map((m) => [m.id, m]));
    const slots = new Map<string, SlotRow>();
    for (const s of await slotsOn(c, zone)) {
      if (moments.has(s.moment_id)) slots.set(s.moment_id, s);
      else await withdraw(c, engine.outbox, s, reason, actor, true);
    }
    for (const m of moments.values())
      if (!slots.has(m.id)) {
        const old = await adoptionOf(c, m, zone, now);
        const budget = old === null ? budgetOf(m) : old.budget_ms;
        slots.set(m.id, await newSlot(c, m.id, zone, m.starts_at, budget));
        if (old !== null) {
          adopted.set(m.id, m);
          if (old.hero && z0.holder === null) z0 = { holder: m.id, free_since: null };
        }
        // Only a moment asked for in this very pass (or one that starts later) runs from its own
        // start; one reaching a zone late gets its full time there (rule 2).
        if (m.id === requested || m.starts_at.getTime() > now.getTime()) own.add(m.id);
      }
    for (const id of carried?.inside ?? []) {
      const s = slots.get(id);
      if (s !== undefined) Object.assign(s, { granted: "inside", inside_of: carried?.holder });
    }
    const ins = [...slots.values()].map((s) => {
      const m = moments.get(s.moment_id) as MomentRow;
      return slotIn(s, m, rankOn(orders, zone, m.class), air, seen.has(m.id), unplaced);
    });
    const plan = planZone(now.getTime(), z0, ins, air);
    const condensed: ZonePlan["condensed"] =
      plan.condensed ?? (carried !== null && plan.zone.holder === carried.holder ? carried : null);
    if (plan.ends.length > 0) {
      // As the plan has it: the gap from when the holder's time ran out, or its next segment.
      z0 = plan.zone;
      carried = condensed;
      for (const e of plan.ends) {
        const m = moments.get(e.moment_id);
        if (m !== undefined) await engine.endHere(c, m, e.reason, now, zone);
      }
      continue;
    }
    for (const out of plan.slots) {
      const s = slots.get(out.moment_id) as SlotRow;
      const m = moments.get(out.moment_id) as MomentRow;
      const steps = condensedSteps(plan.slots, out, moments, air);
      // A round newly condensed plays all its steps from now, in an override of its own (rule 6).
      const restart = condensed?.holder === m.id && steps !== null;
      if (restart)
        s.budget_ms = playedAt(s, now) + steps.reduce((t, x) => t + (x.duration_ms as number), 0);
      const stepsDown = s.granted === "hero" && out.granted === "down";
      apply(s, out, m, air, now, own.has(m.id) && !restart ? m.starts_at : now);
      if (stepsDown) await noteStepDown(c, zone, m, out, now);
      await send(
        c,
        engine.outbox,
        m,
        s,
        out,
        rankOn(orders, zone, m.class),
        steps,
        // Shown in the pass that asked for it: from its own start, so a story's late take plays
        // from the item's time (SU3); else from now, minus what it already played (rule 2).
        restart ? now : own.has(m.id) ? m.starts_at : new Date(now.getTime() - playedAt(s, now)),
        restart,
        actor,
      );
      await saveSlot(c, s);
      await syncExpiry(c, m.id);
    }
    // D19: the old override ends only once the per-zone one has started.
    // It covers every zone of the moment, so it waits for the last zone's first pass.
    for (const m of adopted.values())
      if (await slotsEverywhere(c, m)) await endOld(c, engine.outbox, m, reason, actor, true);
    await saveZone(c, zone, plan.zone);
    return;
  }
}

/**
 * The slot's clock and place as the plan has them (D5: the clock runs from the grant). `from`:
 * when its clock starts if it goes on air now; a new moment's own start (a story's plan).
 */
function apply(
  s: SlotRow,
  out: SlotOut,
  m: MomentRow,
  air: AirSettings,
  now: Date,
  from: Date,
): void {
  const was = onAir(s.granted);
  const is = onAir(out.granted);
  if (was && !is) pause(s, now);
  if (!was && is) resume(s, from);
  // A hero holder Screen hid was paused; stepping down must not leave its clock stopped for good.
  if (was && is && s.granted === "hero" && out.granted === "down") resume(s, now);
  s.granted = out.granted;
  s.inside_of = out.inside_of;
  s.queued_since = new Date(out.queued_since);
  s.tenure_from_ms = out.tenure_from_ms;
  // Paused on air (Screen hides it or leaves it unplaced): no end of its own, or Screen would
  // drop the claim at it while Moments still holds the zone for the time it has left (rule 2).
  s.ends_at = !is
    ? new Date(staleAt(m, air))
    : s.on_air_since === null || s.budget_ms === null
      ? null
      : new Date(s.on_air_since.getTime() + s.budget_ms - s.played_ms);
}

interface Sent extends SentOverride {
  steps: Record<string, unknown>[] | null;
  starts_at: string;
}

/** Sends, changes or ends the moment's override on this zone as the plan wants it. */
async function send(
  c: SqlClient,
  outbox: Outbox,
  m: MomentRow,
  s: SlotRow,
  out: SlotOut,
  rank: number,
  condensed: Record<string, unknown>[] | null,
  from: Date,
  restart: boolean,
  actor: Actor | null,
): Promise<void> {
  // A restart is a new generation: a `.changed` never moves `starts_at` (contracts/screen.md).
  // The moment keeps running, so the take-back is nobody's and no end's: the pass's own reason
  // and actor belong to what made the pass, another moment's end or a crew action.
  if (out.regions === null || restart) await withdraw(c, outbox, s, "cleared", null, false);
  if (out.regions === null) return;
  const by = actor?.user_id ?? null;
  const base = {
    kind: m.kind,
    zones: [s.zone_key],
    rank,
    template: m.template,
    content: drainOnZone(m.content, s, onAir(out.granted)),
    regions: out.regions,
    expires_at: s.ends_at?.toISOString() ?? null,
    steps: condensed ?? m.steps,
  };
  if (s.override_id === null) {
    s.generation += 1;
    const id = `${m.id}.${s.zone_key}${s.generation > 1 ? `.${String(s.generation)}` : ""}`;
    // Screen plays steps from `starts_at`: one held back goes on where it stopped (rule 2).
    const next: Sent = {
      id,
      ...base,
      starts_at: from.toISOString(),
    };
    s.override_id = id;
    await putOverride(c, m.id, next);
    await outbox.add(
      c,
      "moments.override.started",
      { override: wire(m, next), actor_user_id: by },
      { version: 1 },
    );
    return;
  }
  const before = (await liveOverrides(c, m.id)).find((o) => o.override_id === s.override_id)
    ?.sent as Sent | undefined;
  if (before === undefined) {
    s.override_id = null;
    return send(c, outbox, m, s, out, rank, condensed, from, false, actor);
  }
  // A condensed round plays its steps from its `starts_at` and lasts their sum: remade after a
  // member left, they would run longer and the card would jump. With the same members the step
  // length holds, so fresh steps carry a renewal's content (rule 5).
  const shrank = condensed !== null && before.steps?.length !== condensed.length;
  const steps = shrank && before.steps !== null ? before.steps : base.steps;
  const next: Sent = { id: before.id, ...base, steps, starts_at: before.starts_at };
  const changed = overrideChanges(before, next);
  if (!isDeepStrictEqual(before.steps ?? null, next.steps)) changed.push("steps");
  if (changed.length === 0) return;
  await putOverride(c, m.id, next);
  await outbox.add(
    c,
    "moments.override.changed",
    { override: wire(m, next), changed, actor_user_id: by },
    { version: 1 },
  );
}

/** Takes the moment's override off its zone; `drop` also forgets the slot (it left the zone). */
export async function withdraw(
  c: SqlClient,
  outbox: Outbox,
  s: SlotRow,
  reason: EndReason,
  actor: Actor | null,
  drop: boolean,
): Promise<void> {
  if (s.override_id !== null) {
    await endOverride(c, s.override_id);
    await outbox.add(
      c,
      "moments.override.ended",
      {
        override_id: s.override_id,
        zones: [s.zone_key],
        reason,
        final: true,
        actor_user_id: actor?.user_id ?? null,
      },
      { version: 1 },
    );
    s.override_id = null;
  }
  if (drop) await dropSlot(c, s.moment_id, s.zone_key);
}

/** Every slot of an ended moment comes off its zone; the zones it held get a pass. */
export async function withdrawAll(
  c: SqlClient,
  outbox: Outbox,
  m: MomentRow,
  reason: EndReason,
  actor: Actor | null,
): Promise<string[]> {
  const zones: string[] = [];
  for (const s of await slotsOf(c, m.id)) {
    await withdraw(c, outbox, s, reason, actor, true);
    zones.push(s.zone_key);
  }
  // One that ended before a pass adopted it (D19) still has its old override.
  await endOld(c, outbox, m, reason, actor, false);
  return zones;
}

/** The Override as the events carry it (events.md, Screen overrides; screen.md, claims). */
function wire(m: MomentRow, s: Sent): Record<string, unknown> {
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
    effect: m.effect,
    sound: null,
    steps: s.steps,
    on_end: "resume",
    starts_at: s.starts_at,
    ends_at: null,
  };
}
