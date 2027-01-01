/**
 * The built-in rules (contracts/moments.md, Built-in rules; D7, D8): each turns catalog events
 * into a moment through the same arbiter as everyone's request. They are written against the
 * catalog's outlines (contracts/events.md) and fire once the emitters appear; a later step may
 * redefine its own. Settings per event override the defaults below field by field.
 */
import type { Event, SqlClient } from "@lanstage/kit";
import type { Language } from "@lanstage/kit/i18n";
import { isClass } from "./arbiter.js";
import { words } from "./i18n/catalog.js";
import type { Class } from "./arbiter.js";
import type { Engine } from "./engine.js";
import { matchLabel } from "./match-label.js";
import { leaderboardView } from "./sources.js";
import { lockRunningByKey } from "./store.js";
import type { Binding } from "./store.js";
import { loadStories } from "./story/store.js";
import { rulesOff } from "./story/presets.js";
import { orderContent, pizzaMoments } from "./rules-pizza.js";
import { FINALS_RULES, finalsMoments } from "./rules-finals.js";
import type { FinalsNow } from "./rules-finals.js";
import { PIZZA_LATE, inRange, refusal, valueOf } from "./times.js";

export interface RuleSettings {
  enabled: boolean;
  template: string;
  class: Class;
  regions: string[];
  ttl_seconds: number;
  zones: string[];
  /** The cue its moment's start plays (contracts/moments.md, Cues and sound), or null. */
  cue: string | null;
  /** The pizza rule's only (#1485): how long On the way stays past its estimate, minutes. */
  late_minutes?: number;
}

type Data = Record<string, unknown>;
const obj = (v: unknown): Data => (typeof v === "object" && v !== null ? (v as Data) : {});
const list = (v: unknown): Data[] => (Array.isArray(v) ? v.map(obj) : []);
const str = (v: unknown): string | null => (typeof v === "string" ? v : null);
const names = (people: unknown): string[] =>
  list(people)
    .map((p) => str(p.name))
    .filter((n): n is string => n !== null);

interface RuleDef {
  id: string;
  on: string[];
  /** Events that end the moment early with `source_ended` (E5). */
  ends: string[];
  templates: string[];
  defaults: RuleSettings;
  applies?: (d: Data) => boolean;
  ref: (d: Data) => string;
  /** Its view-model, its own words in the event's language (#1606). */
  content: (d: Data, e: Event, lang: Language) => Data;
  binding?: Binding;
  /** Its moments are its own module's (rules-pizza.ts): the loop below leaves its events alone. */
  own?: boolean;
}

const RULE = (
  d: Omit<RuleDef, "defaults"> & { defaults: Omit<RuleSettings, "enabled" | "zones"> },
): RuleDef => ({ ...d, defaults: { enabled: true, zones: [], ...d.defaults } });

export const RULES: readonly RuleDef[] = [
  RULE({
    id: "match_called",
    on: ["tournament.match.called"],
    ends: ["tournament.match.started"],
    templates: ["match_called"],
    defaults: {
      template: "match_called",
      class: "tournament",
      regions: ["hero", "rail"],
      ttl_seconds: 300,
      cue: "tournament.start",
    },
    ref: (d) => str(obj(d.match).id) ?? "",
    // The spot in the event's language from the match's parts (#1606), else its own label.
    content: (d, _e, lang) => ({
      label: matchLabel(obj(d.match), lang) ?? str(obj(d.match).label) ?? "",
      game_name: str(obj(obj(d.session).game).name) ?? "",
      teams: list(obj(d.match).teams).map((t) => ({
        name: str(t.name) ?? names(t.people).join(" & "),
        names: names(t.people),
      })),
      voice_channels: [],
    }),
  }),
  RULE({
    id: "standings",
    on: ["tournament.leaderboard.changed"],
    ends: [],
    templates: ["leaderboard"],
    defaults: {
      template: "leaderboard",
      class: "tournament",
      regions: ["hero", "rail"],
      ttl_seconds: 120,
      cue: null,
    },
    // A correction is no news (#1495, E7): a bound standings box takes it quietly, no replay.
    applies: (d) => d.corrected !== true,
    ref: () => "",
    content: (d, _e, lang) => leaderboardView(d.top, lang),
    binding: { source: "leaderboard" },
  }),
  RULE({
    id: "finals_result",
    on: ["tournament.match.finished"],
    ends: [],
    templates: ["winner_card"],
    defaults: {
      template: "winner_card",
      class: "finals",
      regions: ["hero"],
      ttl_seconds: 120,
      cue: "tournament.post",
    },
    applies: (d) => obj(d.session).is_final === true,
    ref: (d) => str(obj(d.match).id) ?? "",
    content: (d, _e, lang) => {
      const first = list(d.results).sort((a, b) => Number(a.rank) - Number(b.rank))[0] ?? {};
      const say = words(lang);
      const game = str(obj(obj(d.session).game).name) ?? say("rule.finals_result.the_final");
      return {
        title: say("rule.finals_result.title", { game }),
        names: names(first.people),
        points: typeof first.points === "number" ? first.points : null,
        image_url: null,
      };
    },
  }),
  RULE({
    id: "pizza",
    on: [
      "pizza.order.opened",
      "pizza.order.closing",
      "pizza.order.placed",
      "pizza.order.changed",
      "pizza.order.arrived",
      "pizza.order.reopened",
      "pizza.order.reverted",
    ],
    ends: ["pizza.order.closed", "pizza.order.cancelled", "pizza.order.done"],
    templates: ["pizza_placed"],
    defaults: {
      template: "pizza_placed",
      class: "announcement",
      // Food as hero moments (#787 D8): the hero first, then the food box, which Screen draws in
      // the box's words (#771), then the ticker where a layout has no venue rail.
      regions: ["hero", "venue_rail", "ticker"],
      ttl_seconds: 300,
      cue: "pizza.placed",
      late_minutes: PIZZA_LATE.default,
    },
    ref: (d) => str(obj(d.order).id) ?? "",
    content: (d) => orderContent(obj(d.order)),
    own: true,
  }),
  RULE({
    id: "hot_game",
    on: ["games.surge.started"],
    ends: ["games.surge.ended"],
    templates: ["hot_game"],
    defaults: {
      template: "hot_game",
      class: "hot_game",
      regions: ["hero", "rail"],
      ttl_seconds: 120,
      cue: "chrome.hot",
    },
    ref: (d) => str(obj(d.game).id) ?? "",
    content: (d, e) => {
      const g = obj(d.game);
      return {
        game: { id: str(g.id), name: str(g.name) ?? "", cover_url: str(g.cover_url) },
        players: d.players ?? 0,
        since: e.time,
      };
    },
  }),
  // The mini tourney's news (#1723): their moments are rules-finals.ts's.
  ...FINALS_RULES.map((d) => RULE(d)),
];

export const RULE_IDS = RULES.map((r) => r.id);

export interface RuleView extends RuleSettings {
  rule_id: string;
  on: string[];
  templates: string[];
  revision: number;
}

export async function loadRules(c: SqlClient): Promise<RuleView[]> {
  const { rows } = await c.query(`SELECT rule_id, settings, revision FROM moments_rules`, []);
  const saved = new Map(rows.map((r) => [r.rule_id as string, r]));
  return RULES.map((r) => {
    const row = saved.get(r.id);
    const stored = (row?.settings as Partial<RuleSettings> | undefined) ?? {};
    return {
      rule_id: r.id,
      on: r.on,
      templates: r.templates,
      ...r.defaults,
      ...stored,
      // Saved before #1485, or out of its range: the default.
      ...(r.defaults.late_minutes === undefined
        ? {}
        : { late_minutes: valueOf(stored.late_minutes, PIZZA_LATE) }),
      revision: (row?.revision as number | undefined) ?? 0,
    };
  });
}

/** Why the settings are refused, or null. */
export function checkRule(id: string, s: Data): string | null {
  const def = RULES.find((r) => r.id === id);
  if (def === undefined) return "No such rule.";
  const zoneKey = /^[a-z0-9_-]{2,32}$/;
  const roles = ["full", "hero", "rail", "venue_rail", "ticker", "overlay"];
  if (typeof s.enabled !== "boolean") return "`enabled` is true or false.";
  if (typeof s.template !== "string" || !def.templates.includes(s.template)) {
    return `\`template\` is one of ${def.templates.join(", ")}.`;
  }
  if (!isClass(s.class) || s.class === "emergency")
    return "`class` names a class other than the emergency.";
  if (
    !Array.isArray(s.regions) ||
    s.regions.length === 0 ||
    !s.regions.every((r) => roles.includes(r as string))
  ) {
    return "`regions` lists region roles.";
  }
  if (
    !Number.isInteger(s.ttl_seconds) ||
    (s.ttl_seconds as number) < 1 ||
    (s.ttl_seconds as number) > 7200
  ) {
    return "`ttl_seconds` is 1 to 7200.";
  }
  if (!Array.isArray(s.zones) || !s.zones.every((z) => typeof z === "string" && zoneKey.test(z))) {
    return "`zones` lists zone keys.";
  }
  if (!(s.cue === null || (typeof s.cue === "string" && s.cue.length <= 64)))
    return "`cue` is a cue name or null.";
  if (s.late_minutes !== undefined) {
    if (def.defaults.late_minutes === undefined) return "Only the pizza rule has `late_minutes`.";
    if (!inRange(s.late_minutes, PIZZA_LATE)) return refusal(PIZZA_LATE);
  }
  return null;
}

/** Runs every rule an event fires or ends; what finds the hero held waits in the queue (#777). */
export async function applyRules(
  c: SqlClient,
  engine: Engine,
  e: Event,
  now: Date,
  /** Food on (`pizza.enabled`): off, the pizza rule only ends its moments (#918). */
  food = true,
  /** "Pizza is here"'s full screen, minutes (Screen's `food_full_minutes`, #1184). */
  foodFullMinutes?: number,
  /** Moments on (`moments.enabled`, #745): off, every rule only ends its moments. */
  on = true,
  /** The bot's Finals read, for a `bot.finals.*` event (#1723); undefined: not read. */
  finals?: FinalsNow | null,
): Promise<void> {
  const rules = await loadRules(c);
  const lang = await engine.language();
  // A preset on for the event shows the same happening: its rule is off (SD6, WD2).
  const shownByPreset = rulesOff((await loadStories(c)).stories, e.type);
  const pizza = rules.find((r) => r.rule_id === "pizza");
  if (pizza !== undefined)
    await pizzaMoments(c, engine, e, now, food && on ? pizza : { ...pizza, enabled: false }, foodFullMinutes, lang); // prettier-ignore
  await finalsMoments(c, engine, e, now, rules, finals, on, lang);
  for (const def of RULES) {
    const s = rules.find((r) => r.rule_id === def.id);
    if (s === undefined || def.own === true) continue;
    // A preset that takes this event over also ends the rule's older moment of the same source
    // (the placed order, when Pizza orders ready shows it arrived), so the source has one voice.
    const takenOver = shownByPreset.has(def.id) && def.on.includes(e.type);
    if (def.ends.includes(e.type) || takenOver) {
      const m = await lockRunningByKey(c, `${def.id}:${def.ref(e.data)}`);
      if (m !== null) await engine.end(c, m, "source_ended", null, now);
    }
    if (!on || !s.enabled || takenOver || !def.on.includes(e.type)) continue;
    if (def.applies?.(e.data) === false) continue;
    const ref = def.ref(e.data);
    await engine.request(
      c,
      {
        class: s.class,
        template: s.template,
        content: def.content(e.data, e, lang),
        origin: "rule",
        rule_id: def.id,
        why: `rule: ${e.type}`,
        regions: s.regions,
        ttl_seconds: s.ttl_seconds,
        zones: s.zones,
        source: { module: e.source, event_id: e.id, ref: ref === "" ? null : ref },
        dedupe_key: `${def.id}:${ref}`,
        binding: def.binding ?? null,
        cue: s.cue,
        happening: ref === "" ? null : `${e.type}:${ref}`,
      },
      now,
    );
  }
}
