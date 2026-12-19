/**
 * The bracket preview (mockup plan-bracket-preview): for the run's entrants and each team size,
 * every fitting format from the core with its match count and an estimated length. Read again on
 * each call, so it follows the sign-ups.
 */
import { build_format, fitting_formats, type Template } from "@lanstage/tourney-core";
import type { Settings } from "./types.js";

/**
 * The longest a format may take: each round's most games one after another (a round's matches
 * play side by side), with a changeover between games.
 */
export function estimatedMinutes(template: Template, teams: number, s: Settings): number {
  const withBest: Template =
    template.kind === "single_elimination" || template.kind === "double_elimination"
      ? { ...template, best_of: s.best_of, final_best_of: s.final_best_of }
      : template.kind === "heat"
        ? { ...template, best_of: s.best_of }
        : template;
  const format = build_format(withBest, teams);
  const games = format.rounds.map((r) =>
    r.series ? (r.series.max_games ?? r.series.first_to * 2 - 1) : 1,
  );
  const total = games.reduce((a, g) => a + g, 0);
  return total * s.match_minutes + Math.max(0, total - 1) * s.changeover_minutes;
}

export function preview(players: number, s: Settings, sizes: number[]) {
  return {
    players,
    sizes: sizes.map((team_size) => {
      const p = fitting_formats(players, {
        team_size,
        teams_per_match: s.teams_per_match,
        ...(s.team_limit === null ? {} : { limit: s.team_limit }),
        third_place: s.third_place,
        reset: s.reset_final,
      });
      return {
        team_size,
        teams: p.teams,
        left_over: p.left_over,
        over_limit: p.over_limit,
        formats: p.formats.map((f) => ({
          template: f.template,
          matches: f.matches,
          rounds: f.rounds,
          byes: f.byes,
          estimated_minutes: estimatedMinutes(f.template, p.teams, s),
        })),
      };
    }),
  };
}
