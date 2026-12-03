import { TourneyError } from "../error.js";
import { check_format } from "../format.js";
import { finals, type FinalsFormat } from "../presets/finals.js";
import type { Format, Selection, Series } from "../types.js";
import { doubleElimination, singleElimination } from "./bracket.js";

/**
 * A format's recipe. `best_of` is per match (1, 3, 5, …; 1 by default) and `final_best_of` for
 * the final, the grand final and its reset. Entrants are given in seed order.
 */
export type Template =
  | { kind: "single_elimination"; best_of?: number; final_best_of?: number; third_place?: boolean }
  | { kind: "double_elimination"; best_of?: number; final_best_of?: number; reset?: boolean }
  | { kind: "heat"; best_of?: number; places?: number }
  | { kind: "preset"; preset: "finals"; format: FinalsFormat };

const bad = (message: string): never => {
  throw new TourneyError("bad_format", message);
};

/**
 * Best of `n` for a group of `teams`: first to a majority of `n`. Two teams always finish
 * within `n` games; with more teams a game may go to a third team, so the limit is the most
 * games that still guarantee a winner.
 */
function bestOf(n: number | undefined, teams: number): Series | undefined {
  const games = n ?? 1;
  if (!Number.isInteger(games) || games < 1 || games % 2 === 0)
    bad(`Best of ${n} is not an odd count`);
  if (games === 1) return undefined;
  const first_to = (games + 1) / 2;
  return { first_to, max_games: (first_to - 1) * teams + 1 };
}

function heat(entrants: number, best_of: number | undefined, places: number | undefined): Format {
  if (entrants < 3) bad("A heat needs 3 teams or more");
  const series = bestOf(best_of, entrants);
  const advance = places ?? (series ? 1 : entrants);
  // Without a series the whole finishing order is recorded, and each place is its own band.
  const bands: Selection[][] = series
    ? [[{ from: "teams", round: 1 }]]
    : Array.from({ length: advance - 1 }, (_, i) => [
        { from: "places", round: 1, first: i + 2, last: i + 2 },
      ]);
  return {
    id: "heat",
    name: "One heat",
    entrants,
    teams_per_match: { min: entrants, max: entrants },
    rounds: [
      {
        name: "Heat",
        arrange: "keep",
        advance,
        groups: [[{ from: "entrants" }]],
        ...(series ? { series } : {}),
      },
    ],
    bands,
  };
}

/** Turns a template into a format for that many entrants; throws TourneyError `bad_format`. */
export function build_format(template: Template, entrants: number): Format {
  if (!Number.isInteger(entrants) || entrants < 2) bad("A format needs at least 2 entrants");
  let format: Format;
  switch (template.kind) {
    case "single_elimination":
      format = singleElimination(entrants, {
        series: bestOf(template.best_of, 2),
        final: bestOf(template.final_best_of, 2),
        third_place: template.third_place ?? false,
      });
      break;
    case "double_elimination":
      // Two teams make no losers' bracket: the "grand final" would replay the only match.
      if (entrants < 3) bad("Double elimination needs 3 teams or more");
      format = doubleElimination(entrants, {
        series: bestOf(template.best_of, 2),
        final: bestOf(template.final_best_of, 2),
        reset: template.reset ?? false,
      });
      break;
    case "heat":
      format = heat(entrants, template.best_of, template.places);
      break;
    case "preset": {
      const named = finals.isFinalsFormat(template.format) ? finals.formats[template.format] : null;
      const preset: string = template.preset;
      if (preset !== "finals" || !named) return bad("Unknown preset format");
      if (named.entrants !== entrants) bad(`Exactly ${named.entrants} teams are required`);
      // A copy: the caller stores and may change its format, and the preset is shared.
      format = structuredClone(named);
      break;
    }
    default:
      return bad("Unknown template");
  }
  check_format(format);
  return format;
}
