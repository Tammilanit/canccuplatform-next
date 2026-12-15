/**
 * A tournament's settings and a session's, from a request body, with the rules that tie them
 * together (contracts/tournament.md, Tournaments and Sessions).
 */
import { invalid } from "./errors.js";
import { DEFAULT_SETTINGS, DEFAULT_TIMINGS } from "./store.js";
import { AWARD_ICONS } from "./types.js";
import type {
  AwardIcon,
  AwardType,
  Mode,
  PointsTable,
  RunSettings,
  TournamentSettings,
} from "./types.js";
import { bool, int, oneOf } from "./validate.js";
import type { Body } from "./validate.js";

export const MODES: readonly Mode[] = ["one_match", "team_best_of_n", "solo_rounds"];
const TEMPLATES = ["single_elimination", "double_elimination", "heat"] as const;
/** A tournament bracket holds at most 8 sides (plan, Direction). */
export const BRACKET_LIMIT = 8;

const object = (v: unknown, field: string): Body => {
  if (typeof v !== "object" || v === null || Array.isArray(v))
    throw invalid(field, "must be an object");
  return v as Body;
};

function pointsOf(v: unknown, base: PointsTable): PointsTable {
  if (v === undefined) return base;
  const p = object(v, "settings.points");
  const ranks = p.ranks ?? base.ranks;
  if (
    !Array.isArray(ranks) ||
    ranks.length > 32 ||
    !ranks.every((x) => Number.isInteger(x) && (x as number) >= 0 && (x as number) <= 1000)
  )
    throw invalid("settings.points.ranks", "must be a list of at most 32 whole numbers 0–1000");
  return {
    ranks: ranks as number[],
    rest: int(p, "rest", 0, 1000, base.rest),
    no_show: int(p, "no_show", 0, 1000, base.no_show),
  };
}

function awardsOf(v: unknown, base: AwardType[]): AwardType[] {
  if (v === undefined) return base;
  if (!Array.isArray(v) || v.length > 30) throw invalid("settings.award_types", "at most 30");
  return v.map((x, i) => {
    const a = object(x, `settings.award_types[${i}]`);
    const id = a.id;
    const name = a.name;
    if (typeof id !== "string" || !/^[a-z0-9_]{1,40}$/.test(id))
      throw invalid(`settings.award_types[${i}].id`, "lowercase letters, digits and _");
    if (typeof name !== "string" || name.trim() === "" || name.length > 60)
      throw invalid(`settings.award_types[${i}].name`, "1 to 60 characters");
    const icon = a.icon ?? "medal";
    if (!AWARD_ICONS.includes(icon as AwardIcon))
      throw invalid(`settings.award_types[${i}].icon`, `one of ${AWARD_ICONS.join(", ")}`);
    return { id, name: name.trim(), points: int(a, "points", 0, 100, 0), icon: icon as AwardIcon };
  });
}

export function tournamentSettings(v: unknown, base = DEFAULT_SETTINGS): TournamentSettings {
  if (v === undefined) return base;
  const b = object(v, "settings");
  return {
    points: pointsOf(b.points, base.points),
    final_size: int(b, "final_size", 2, 64, base.final_size),
    award_types: awardsOf(b.award_types, base.award_types),
    lobby_minutes: int(b, "lobby_minutes", 0, 120, base.lobby_minutes),
    last_call_minutes: int(b, "last_call_minutes", 0, 240, base.last_call_minutes),
    // A tournament saved before #1184 has none of the three: the defaults stand in.
    champion_minutes: int(b, "champion_minutes", 1, 60, base.champion_minutes ?? DEFAULT_TIMINGS.champion_minutes), // prettier-ignore
    finalist_intro_minutes: int(b, "finalist_intro_minutes", 0, 60, base.finalist_intro_minutes ?? DEFAULT_TIMINGS.finalist_intro_minutes), // prettier-ignore
    finalist_card_seconds: int(b, "finalist_card_seconds", 5, 60, base.finalist_card_seconds ?? DEFAULT_TIMINGS.finalist_card_seconds), // prettier-ignore
  };
}

const bestOf = (b: Body, field: string, fallback: number): number => {
  const v = int(b, field, 1, 5, fallback);
  if (![1, 3, 5].includes(v)) throw invalid(field, "must be 1, 3 or 5");
  return v;
};

/**
 * A session's mode and run settings from `b` on top of `base`; the final is solo with no bracket
 * (design, section 6), and solo over several rounds has no teams and no bracket.
 */
export function runSettings(
  b: Body,
  isFinal: boolean,
  base?: { mode: Mode; settings: RunSettings },
): { mode: Mode; settings: RunSettings } {
  const mode = oneOf(b, "mode", MODES, base?.mode ?? "one_match");
  const s = base?.settings;
  const rawTemplate = b.template === undefined ? (s?.template ?? null) : b.template;
  const template =
    rawTemplate === null ? null : oneOf({ template: rawTemplate }, "template", TEMPLATES, "heat");
  const best = mode === "one_match" ? 1 : bestOf(b, "best_of", s?.best_of ?? 1);
  const settings: RunSettings = {
    team_size: int(b, "team_size", 1, 16, s?.team_size ?? 1),
    template,
    best_of: best,
    final_best_of: mode === "one_match" ? 1 : bestOf(b, "final_best_of", s?.final_best_of ?? best),
    third_place: bool(b, "third_place", s?.third_place ?? false),
    reset_final: bool(b, "reset_final", s?.reset_final ?? false),
    match_minutes: int(b, "match_minutes", 1, 600, s?.match_minutes ?? 20),
    rounds: mode === "solo_rounds" ? int(b, "rounds", 1, 20, s?.rounds ?? 3) : 1,
    solo_scoring: oneOf(b, "solo_scoring", ["sum", "average"], s?.solo_scoring ?? "sum"),
  };
  if (mode === "solo_rounds" && (settings.team_size !== 1 || template !== null))
    throw invalid("mode", "solo over several rounds has no teams and no bracket");
  if (isFinal && (settings.team_size !== 1 || template !== null))
    throw invalid("is_final", "the grand final is solo, with no bracket");
  return { mode, settings };
}

const bracketOf = (s: RunSettings) =>
  s.template === "single_elimination" || s.template === "double_elimination";

/** What matches is told of a session's run (contracts/matches.md, The Run). */
export function runBody(mode: Mode, s: RunSettings): Record<string, unknown> {
  return { mode, ...s, team_limit: bracketOf(s) ? BRACKET_LIMIT : null };
}
