/** A run's settings from the owner's body, with the rules that tie them to the mode. */
import { invalid } from "./errors.js";
import type { Mode, Settings, TemplateKind } from "./types.js";
import { bool, int, oneOf } from "./validate.js";
import type { Body } from "./validate.js";

export const MODES: readonly Mode[] = ["one_match", "team_best_of_n", "solo_rounds"];
const TEMPLATES: readonly TemplateKind[] = ["single_elimination", "double_elimination", "heat"];
const BEST_OF = [1, 3, 5];

function bestOf(b: Body, field: string, fallback: number): number {
  const v = int(b, field, 1, 5, fallback);
  if (!BEST_OF.includes(v)) throw invalid(field, "must be 1, 3 or 5");
  return v;
}

/**
 * The settings `b` asks for, on top of `base` (a run's current ones, for a change). One match
 * plays one game; solo over several rounds has no teams and no bracket.
 */
export function readSettings(mode: Mode, b: Body, base?: Settings): Settings {
  const team_size = int(b, "team_size", 1, 16, base?.team_size ?? 1);
  const best_of = mode === "one_match" ? 1 : bestOf(b, "best_of", base?.best_of ?? 1);
  const final_best_of =
    mode === "one_match" ? 1 : bestOf(b, "final_best_of", base?.final_best_of ?? best_of);
  const rawTemplate = b.template === undefined ? (base?.template ?? null) : b.template;
  const template =
    rawTemplate === null ? null : oneOf({ template: rawTemplate }, "template", TEMPLATES, "heat");
  const tpm = (b.teams_per_match ?? base?.teams_per_match ?? { min: 2, max: 64 }) as Body;
  if (typeof tpm !== "object" || Array.isArray(tpm)) {
    throw invalid("teams_per_match", "must be {min, max}");
  }
  const min = int(tpm, "min", 2, 64);
  const max = int(tpm, "max", min, 64);
  const limit = b.team_limit === undefined ? (base?.team_limit ?? null) : b.team_limit;
  const settings: Settings = {
    team_size,
    best_of,
    final_best_of,
    rounds: mode === "solo_rounds" ? int(b, "rounds", 1, 20, base?.rounds ?? 3) : 1,
    solo_scoring: oneOf(b, "solo_scoring", ["sum", "average"], base?.solo_scoring ?? "sum"),
    template,
    third_place: bool(b, "third_place", base?.third_place ?? false),
    reset_final: bool(b, "reset_final", base?.reset_final ?? false),
    team_limit: limit === null ? null : int({ team_limit: limit }, "team_limit", 2, 256),
    teams_per_match: { min, max },
    match_minutes: int(b, "match_minutes", 1, 600, base?.match_minutes ?? 20),
    changeover_minutes: int(b, "changeover_minutes", 0, 120, base?.changeover_minutes ?? 5),
  };
  if (mode === "solo_rounds" && (team_size !== 1 || template !== null)) {
    throw invalid("mode", "solo over several rounds has no teams and no bracket");
  }
  return settings;
}

/** A bracket: rounds of two-sided matches, each with its own steps and runner. */
export const isBracket = (s: Settings): boolean =>
  s.template === "single_elimination" || s.template === "double_elimination";

export const isSolo = (s: Settings): boolean => s.team_size === 1;

/**
 * The settings a mode change starts from: the run's own, less what the new mode shapes itself
 * (solo over several rounds has no teams, no bracket and its own number of rounds).
 */
export function carried(base: Settings, from: Mode, to: Mode): Settings {
  if (to !== "solo_rounds" || from === "solo_rounds") return base;
  return { ...base, team_size: 1, template: null, rounds: 3 };
}
