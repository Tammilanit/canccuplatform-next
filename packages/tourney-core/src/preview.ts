import { build_format, type Template } from "./templates/index.js";

export interface PreviewOptions {
  team_size: number;
  /** The game's teams in one match. */
  teams_per_match: { min: number; max: number };
  /** Over this many teams the formats are listed but flagged (the tournament: 8). */
  limit?: number;
  third_place?: boolean;
  reset?: boolean;
}

export interface FittingFormat {
  /** Ready for build_format with `teams` entrants. */
  template: Template;
  /** Matches and rounds that may be played: a reset final counts when it is on. */
  matches: number;
  rounds: number;
  /** Teams that wait while round 1 plays. */
  byes: number;
}

export interface Preview {
  teams: number;
  left_over: number;
  over_limit: boolean;
  formats: FittingFormat[];
}

/**
 * How `players` split at `team_size`, and every step 7 format that fits that many teams, with
 * the counts behind the estimated length. Brackets need two-team games; a heat needs all teams
 * in one game. The best-of settings change no count, so they are not asked for.
 */
export function fitting_formats(players: number, opts: PreviewOptions): Preview {
  const teams = Math.floor(players / opts.team_size);
  const { min, max } = opts.teams_per_match;
  const templates: Template[] = [];
  if (teams >= 2 && min <= 2 && max >= 2) {
    // Below 4 teams there are no two semi-finals to give a third-place match.
    const third_place = (opts.third_place ?? false) && teams >= 4;
    templates.push({ kind: "single_elimination", third_place });
    if (teams >= 3) templates.push({ kind: "double_elimination", reset: opts.reset ?? false });
  }
  if (teams >= 3 && teams >= min && teams <= max) templates.push({ kind: "heat" });
  return {
    teams,
    left_over: players - teams * opts.team_size,
    over_limit: opts.limit !== undefined && teams > opts.limit,
    formats: templates.map((template) => {
      const format = build_format(template, teams);
      const first = format.rounds[0]?.groups ?? [];
      const seeded = first
        .flat()
        .filter((s) => s.from === "entrants" && s.seed !== undefined).length;
      return {
        template,
        matches: format.rounds.reduce((a, r) => a + (r.groups?.length ?? 1), 0),
        rounds: format.rounds.length,
        byes: template.kind === "heat" ? 0 : teams - seeded,
      };
    }),
  };
}
