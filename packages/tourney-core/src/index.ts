// The general API (snake_case, docs/plans/tourney-core.md, The API). finals-core v1's names
// live on the compat subpaths `./ladder`, `./rankings` and `./teambuilder`.
import { finals } from "./presets/finals.js";

export type {
  Arrange,
  Format,
  Game,
  Id,
  NextGames,
  Rng,
  Round,
  Selection,
  Series,
} from "./types.js";
export { TourneyError, type ErrorCode } from "./error.js";
export { rng_from_seed, shuffle } from "./rng.js";
export { check_format } from "./format.js";
export { champion, draw, group_winner, next, record_result, validate_result } from "./engine.js";
export { bands, points, rate, type Table } from "./scoring.js";
export {
  standings,
  type Criterion,
  type Standing,
  type StandingsEntry,
  type StandingsOptions,
  type StandingsRow,
} from "./standings.js";
export { build_teams } from "./teams.js";
export { build_format, type Template } from "./templates/index.js";
export {
  fitting_formats,
  type FittingFormat,
  type Preview,
  type PreviewOptions,
} from "./preview.js";
export type { FinalsFormat } from "./presets/finals.js";

export const presets = { finals } as const;
