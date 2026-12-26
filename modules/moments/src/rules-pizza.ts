/**
 * Food as hero moments (#787 D8, sheet 02; contracts/moments.md, Built-in rules): the `pizza`
 * rule's order open, last call, on the way and Pizza is here. Each takes the hero first, then the
 * food box, then the ticker (D7), and covers the food box, so no other box repeats it. One order
 * has one of them at a time: each new stage ends the one before.
 */
import type { Event, SqlClient } from "@lanstage/kit";
import type { Language } from "@lanstage/kit/i18n";
import { words } from "./i18n/catalog.js";
import type { Engine } from "./engine.js";
import type { RuleSettings } from "./rules.js";
import { lockRunningByKey } from "./store.js";
import { PIZZA_LATE } from "./times.js";

type Data = Record<string, unknown>;
const obj = (v: unknown): Data => (typeof v === "object" && v !== null ? (v as Data) : {});
const str = (v: unknown): string | null => (typeof v === "string" ? v : null);

/**
 * Pizza is here holds the full screen this long by default (#1184, decision 1: food concerns many
 * people), unless Screen's `food_full_minutes` says otherwise (0: no full screen at all).
 */
const PIZZA_HERE_MINUTES = 5;
/** The order's names as chips on the full screen (decision 8: names are public), then "+N more". */
const NAMES_SHOWN = 12;
const MAX_TTL_SECONDS = 7200;

/** The order's own words, as the food box tells it (Screen draws the box's view in their place). */
export function orderContent(o: Data): Data {
  return {
    state: str(o.state) ?? "",
    seq: o.seq ?? null,
    pizzeria_name: str(obj(o.pizzeria).name) ?? "",
    target_at: o.target_at ?? null,
    closes_at: o.closes_at ?? null,
    estimate_at: o.estimate_at ?? null,
    pizza_count: o.pizza_count ?? 0,
    people_count: o.people_count ?? 0,
    holder_name: str(obj(o.holder).name),
  };
}

/** Seconds from `now` to `at` and `after` more, at least `least`: a moment as long as its time. */
function ttlUntil(at: unknown, now: Date, least: number, after = 0): number {
  const ms = typeof at === "string" ? Date.parse(at) : NaN;
  if (Number.isNaN(ms)) return least;
  const s = Math.ceil((ms - now.getTime()) / 1000) + after;
  return Math.min(MAX_TTL_SECONDS, Math.max(least, s));
}

/** Each stage's moment: its key, its kicker (in the event's language) and its cue. */
const STAGES = {
  open: { key: "pizza-open", title: "rule.pizza.open.title", cue: "pizza.open" },
  last_call: {
    key: "pizza-last-call",
    title: "rule.pizza.last_call.title",
    cue: "pizza.last_call",
  },
  // The key the rule's placed order always had, so a running one carries on.
  on_the_way: { key: "pizza", title: "rule.pizza.on_the_way.title", cue: null },
} as const;
type Stage = keyof typeof STAGES;

/** What each event ends of the order's moments before it starts its own. */
const ENDS: Readonly<Record<string, readonly Stage[]>> = {
  "pizza.order.closing": ["open"],
  "pizza.order.closed": ["open", "last_call"],
  "pizza.order.placed": ["open", "last_call"],
  "pizza.order.arrived": ["open", "last_call", "on_the_way"],
  "pizza.order.cancelled": ["open", "last_call", "on_the_way"],
  "pizza.order.done": ["open", "last_call", "on_the_way"],
  // An undo: placed back to closed calls nothing in any more; arrived back to placed is on the
  // way again (below).
  "pizza.order.reverted": ["on_the_way"],
};

export async function pizzaMoments(
  c: SqlClient,
  engine: Engine,
  e: Event,
  now: Date,
  s: RuleSettings,
  foodFullMinutes?: number,
  lang: Language = "en",
): Promise<void> {
  const o = obj(e.data.order);
  const id = str(o.id) ?? "";
  if (id === "" || !e.type.startsWith("pizza.order.")) return;
  for (const stage of ENDS[e.type] ?? []) {
    const m = await lockRunningByKey(c, `${STAGES[stage].key}:${id}`);
    if (m !== null) await engine.end(c, m, "source_ended", null, now);
  }
  await pizzaIsHere(c, engine, e, now, s, foodFullMinutes, lang);
  if (!s.enabled) return;
  // How long on the way stays after its estimate, should the arrival come late (#1485).
  const late = (s.late_minutes ?? PIZZA_LATE.default) * 60;
  const show = (stage: Stage, ttl: number, cue: string | null, silent = false) =>
    engine.request(
      c,
      {
        class: s.class,
        template: s.template,
        // The stage, so Screen gives the last call the takeover arc (#1184, decision 2): the whole
        // screen in its opening and final stretch, the rule's regions between.
        content: { ...orderContent(o), title: words(lang)(STAGES[stage].title), stage },
        origin: "rule",
        rule_id: "pizza",
        why: `rule: ${e.type}`,
        regions: s.regions,
        ttl_seconds: ttl,
        zones: s.zones,
        source: { module: e.source, event_id: e.id, ref: id },
        dedupe_key: `${STAGES[stage].key}:${id}`,
        binding: null,
        cue,
        silent,
        happening: `${e.type}:${id}`,
      },
      now,
    );
  if (e.type === "pizza.order.opened" || e.type === "pizza.order.reopened")
    await show("open", ttlUntil(o.closes_at, now, s.ttl_seconds), STAGES.open.cue);
  else if (e.type === "pizza.order.closing")
    await show(
      "last_call",
      ttlUntil(e.data.closes_at ?? o.closes_at, now, 60),
      STAGES.last_call.cue,
    );
  else if (
    e.type === "pizza.order.placed" ||
    (e.type === "pizza.order.reverted" && str(o.state) === "placed")
  )
    await show(
      "on_the_way",
      ttlUntil(o.estimate_at, now, s.ttl_seconds, late),
      // The rule's cue sounds at the arrival (Pizza is here, once per order); On the way shows
      // only its picture (#1613, the product owner's answer of 2026-12-25).
      e.type === "pizza.order.placed" ? s.cue : null,
      true,
    );
  else if (e.type === "pizza.order.changed") {
    // A new close or estimate, in place: only for the stage that runs, never a new one. An open
    // order runs its open moment or, once `.closing` came, its last call: `.closing` comes once
    // per order, so the last call follows a close moved later rather than end at the old one.
    const open = str(o.state) === "open";
    const running = async (st: Stage) =>
      (await lockRunningByKey(c, `${STAGES[st].key}:${id}`)) === null ? null : st;
    const stage = open
      ? ((await running("last_call")) ?? (await running("open")))
      : await running("on_the_way");
    if (stage === null) return;
    const ttl =
      stage === "last_call"
        ? ttlUntil(o.closes_at, now, 60)
        : stage === "open"
          ? ttlUntil(o.closes_at, now, s.ttl_seconds)
          : ttlUntil(o.estimate_at, now, s.ttl_seconds, late);
    await show(stage, ttl, null);
  }
}

/**
 * Pizza is here (#777, contracts/moments.md, Built-in rules): the `pizza` rule's arrival is an
 * announcement on the full screen only, the ticker kept, for Screen's `food_full_minutes` (#1184,
 * decision 1); then it ends and the food box shows the arrival. It also ends on the order's done
 * or cancel.
 */
async function pizzaIsHere(
  c: SqlClient,
  engine: Engine,
  e: Event,
  now: Date,
  s: RuleSettings,
  fullMinutes = PIZZA_HERE_MINUTES,
  lang: Language = "en",
): Promise<void> {
  const o = obj(e.data.order);
  const id = str(o.id) ?? "";
  const key = `order-arrived:${id}`;
  if (
    e.type === "pizza.order.done" ||
    e.type === "pizza.order.cancelled" ||
    e.type === "pizza.order.reverted"
  ) {
    const m = await lockRunningByKey(c, key);
    if (m !== null) await engine.end(c, m, "source_ended", null, now);
    return;
  }
  if (e.type !== "pizza.order.arrived" || !s.enabled) return;
  // The arrival's own source for `once_per_source` (#1643): the open and last-call stages play
  // their cues with the order as their source, so an event whose own cue for the rule is one of
  // theirs would hear nothing at the arrival.
  const arrival = `arrived:${id}`;
  if (fullMinutes <= 0) {
    // 0 minutes: straight to the food box, which shows the arrival itself; the rule's cue still
    // sounds (#1613), once per arrival source, so an arrival again after an undo stays silent.
    // Every container gets the event: one decides it, so the desk's log has one line per zone
    // (#657).
    if (s.cue != null && (await engine.sound?.claim(e.id))) {
      const t = { cue: s.cue, zones: s.zones, key: `${key}:${e.id}`, source: arrival };
      await engine.fireCue(c, t, now);
    }
    return;
  }
  const hold = Math.round(fullMinutes * 60);
  const people = Array.isArray(e.data.people) ? (e.data.people as unknown[]) : [];
  const names = people.flatMap((p) => (str(obj(p).name) === null ? [] : [{ name: str(obj(p).name) }])); // prettier-ignore
  const say = words(lang);
  const title = say("rule.pizza.arrived.title");
  const order =
    typeof o.seq === "number"
      ? say("rule.pizza.arrived.order", { seq: o.seq })
      : say("rule.pizza.arrived.order_ready");
  const place = str(o.pickup);
  const pickup =
    place === null
      ? say("rule.pizza.arrived.collect")
      : say("rule.pizza.arrived.collect_at", { pickup: place });
  const body = `${order} · ${pickup}`;
  const expires = new Date(now.getTime() + hold * 1000);
  await engine.request(
    c,
    {
      class: "announcement",
      template: "announcement",
      content: {
        title,
        body,
        level: "important",
        placement: "hero",
        icon: "food",
        art: { kind: "food", url: null },
        starts_at: now.toISOString(),
        expires_at: expires.toISOString(),
        countdown_at: null,
        // The second beat of a full screen: where to go, apart from the order's number.
        second_line: pickup,
        // A path: Screen makes it whole on the event's hostname, which a rule does not know.
        qr: { url: `/pizza/orders/${id}`, label: say("rule.pizza.arrived.your_order") },
        updated: false,
        ticker_line: `${title} · ${body}`,
        // The full screen's poster (r5-01): the counts, who ordered, where, and who it is for.
        pizza_count: o.pizza_count ?? 0,
        people_count: o.people_count ?? 0,
        holder_name: str(obj(o.holder).name),
        pickup: str(o.pickup),
        names: names.slice(0, NAMES_SHOWN),
        names_more:
          names.length > NAMES_SHOWN
            ? say("rule.pizza.arrived.more", { n: names.length - NAMES_SHOWN })
            : null,
        // Confetti and sparkles, fireworks joining at party (decision 6), and the bar of its hold.
        fx: { kinds: "confetti-sparkles-party", from: now.toISOString() },
        drain: { at: expires.toISOString(), end: new Date(expires.getTime() + hold * 1000).toISOString() }, // prettier-ignore
      },
      origin: "rule",
      rule_id: "pizza",
      why: `rule: ${e.type}`,
      // Full screen only, the ticker kept (chain.ts, overrideHints), for its whole hold.
      regions: ["full"],
      ttl_seconds: hold,
      zones: s.zones,
      source: { module: e.source, event_id: e.id, ref: id },
      dedupe_key: key,
      cue: s.cue,
      cue_source: arrival,
      happening: `${e.type}:${id}`,
    },
    now,
  );
}
