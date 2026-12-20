# @lanstage/tourney-core

The tourney core: the pure engine every competition on the platform runs through. Formats are data (rounds that select their teams from earlier rounds), so one engine runs brackets, heats and THE FINALS' seven formats; around it are the team builder, placements to points, and standings. Any team size, 2..N teams per match.

**Origin and licence.** This package grew from **finals-core** v1.0.1, the bracket engine, rankings and team builder of **THE FINALS mini tourney by c22dragoon**, and keeps its ISC licence ([LICENSE](LICENSE)) and that attribution ([ADR 0030](../../docs/decisions/0030-finals-integrated-one-tourney-core.md)). A module that depends on this package names the library, the mini tourney and the licence in its own README. The design is [docs/plans/tourney-core.md](../../docs/plans/tourney-core.md), with the changes of [step 7's plan](../../docs/briefs/step-7-tournament.md#the-final-issue-set).

**Pure.** No storage, no I/O, no clock and no `Math.random` in the general API; zero runtime dependencies. ESM with TypeScript declarations, Node 22.13+.

## Install (from a module)

```json
{ "dependencies": { "@lanstage/tourney-core": "file:../../packages/tourney-core" } }
```

`npm install` builds it (`prepare`).

## Randomness and replay (D18)

Every function that draws takes an `rng` from the caller. Make a seed, store it with the draw, and pass `rng_from_seed(seed)` (mulberry32): the same seed and inputs give the same groups, so a draw can be replayed and audited. Store the built format with the run too, so a later version of this package never changes a running competition.

## The API

| Export                                                                              | Does                                                                                                                                                                                                                                                          |
| ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `check_format(format)`                                                              | Validates a format; throws `TourneyError` `bad_format`                                                                                                                                                                                                        |
| `build_format(template, entrants)`                                                  | A format from a template: `single_elimination` (`best_of`, `final_best_of`, `third_place`), `double_elimination` (`best_of`, `final_best_of`, `reset`), `heat` (`best_of`, `places`), or `{kind: 'preset', preset: 'finals', format}` (a copy)                |
| `fitting_formats(players, {team_size, teams_per_match, limit, third_place, reset})` | The bracket preview: how the players split into teams, every fitting template with its matches, rounds and byes, and whether the teams are over the caller's limit                                                                                            |
| `draw(format, entrant_ids, rng)`                                                    | Round 1's groups; entrants in seed order                                                                                                                                                                                                                      |
| `validate_result(format, game, order)`                                              | `order` or a `TourneyError` (`unknown_round`, `wrong_count`, `duplicate`, `not_in_game`) with finals-core's English message                                                                                                                                   |
| `record_result(format, game, order)`                                                | The round's `advance` places of a whole finishing order (from 1st place down, each of the game's teams at most once), checked as `validate_result` checks them, or the same `TourneyError` codes                                                              |
| `next(format, games, rng, entrant_ids?)`                                            | `{round, games: [{group, teams}]}`: the next game of each open series, or the next round once the current one is decided; `null` while a game is unplayed or when the run is over. Brackets with byes need `entrant_ids`                                      |
| `champion(format, games)`                                                           | The champion's id (0 included) or `null`                                                                                                                                                                                                                      |
| `bands(format, games, entrant_ids)`                                                 | Each entrant's band: 1 the champion, then the format's bands (2 the other finalists, …), `null` the rest                                                                                                                                                      |
| `points(table, band, {no_show})`                                                    | Points (or a rating delta) for a band from `{ranks, rest, no_show}`                                                                                                                                                                                           |
| `standings(rows, chain, {tie_break_order, aggregate})`                              | Sorted rows with `rank` and `tied`; `chain` from `points`, `firsts`, `played`, `tie_break` (D3); `aggregate` `sum` or `best`                                                                                                                                  |
| `rate(current, delta, {min, max})`                                                  | A rating moved and clamped                                                                                                                                                                                                                                    |
| `group_winner(format, games)`                                                       | One match's winner (its one game or its series), or null while undecided                                                                                                                                                                                      |
| `build_teams(players, {size, rng, tries = 20, apart})`                              | Teams of `size` with the most even total `strength`; a keep-apart pair never shares a team when some split avoids it, and `together` lists the pairs that had to; `RangeError` unless the count is a multiple of `size`, or on a pair naming one player twice |
| `rng_from_seed(seed)`, `shuffle(items, rng)`                                        | The seeded source and the shuffle every draw uses                                                                                                                                                                                                             |
| `presets.finals`                                                                    | THE FINALS: `team_size`, `teams_per_match`, `rating`, `formats` (the seven), `tables`, `format_for_teams(n, current)`                                                                                                                                         |

A **game** is `{round, group, teams, result}`: `result` lists ids from 1st place down (as many as the round's `advance`), or `null` while unplayed; the games of one series share a `group`.

**Templates.** Brackets seed 1 against the last seed, and give the top seeds the byes; each match plays in the first round its teams are known, so a round holds winners' and losers' bracket matches side by side. Single elimination plays the third-place match (4 teams or more) in a round of its own just before the final, at the per-match best of. Double elimination needs 3 teams or more. Double elimination has no reset final unless `reset` is set; with it, a second final follows when the losers-bracket side wins the first. A heat is one match of all its teams; best of 1 records the whole finishing order.

## Compat subpaths

`@lanstage/tourney-core/ladder`, `/rankings` and `/teambuilder` keep finals-core v1.0.1's exports, signatures, defaults (`Math.random`, the `eight` format) and messages, built over `presets.finals`, plus v1.1.0's `formatForTeams`. The differences from v1 are the plan's (docs/plans/tourney-core.md, What breaks): no `TEAMS_PER_SEASON`, a champion id of 0 counts, the no-repeat reshuffle is bounded, `drawRound1` throws on a duplicate team id, and the team builder throws a `RangeError` on a count that is not a multiple of 3.

## Equivalence tests

`test/reference/` holds finals-core v1.0.1 as it was ([its README](test/reference/README.md)).

- **Q1:** v1's own 20 tests (`test/v1/`), unchanged but for their imports, run on the compat subpaths with Node's test runner.
- **Q2:** the same flows through the general API (`test/finals-*.test.ts`).
- **Q3:** `test/equivalence.test.ts`: v1, the compat subpaths and the general API side by side on the same seeded source, 7 formats × seeds 1–1000, every draw, result check (and its error messages), next round, champion and ranking delta; the tables, an unknown format string, `clamp` and the team builder.
- **Q5:** `test/finals-q5.test.ts`: `format_for_teams` (E13) and the bounded `shuffle_no_repeat`.

## Check

```sh
npm ci && npm run lint && npm run typecheck && npm test
```

`npm test` runs vitest, builds, then runs Q1 on the built compat subpaths. CI runs the same through `scripts/check-module packages/tourney-core` (the `lint-types-test (tourney-core)` job).
