# Matches contract

The `matches` module runs every competitive session as a **run** ([step 7 plan](../docs/briefs/step-7-tournament.md#the-split), [design, section 4](../docs/briefs/step-7-tournament/decisions.md#4-approaches-considered-the-po-picked-c)): a run has a purpose, a mode and a format, its rounds, matches and teams, the game master's timeline with its undo until Lock, roster snapshots, score screenshot drafts, settled results and the bracket preview. It calls the tourney core ([packages/tourney-core](../packages/tourney-core/README.md)) in-process. The module that owns a purpose creates its runs; the tournament owns `tournament_session` (#127) and keeps emitting the catalogue's `tournament.*` events, derived from these `matches.*` ones ([design, section 12](../docs/briefs/step-7-tournament/decisions.md#12-calls-the-lead-made-after-the-builder-check-for-the-po-to-check)). The machine-readable API is [matches.openapi.yaml](matches.openapi.yaml).

## Tenancy
Every run belongs to one event (tenant), from the request's hostname ([tenants.md](tenants.md)); the owner's internal paths name it in `tenant_id`. Every table is per tenant under RLS. Strengths, seeding and last time's pairs read only this event's runs.

## Purposes
| Purpose | Owner | Meaning |
|---|---|---|
| `tournament_session` | `tournament` | A session of one of the event's tournaments |

Only the owner creates, changes and lists its purpose's runs on the internal API. What a later purpose needs (the Games track's mini tournaments, self-made teams, their own ratings) comes as additive values then.

## Rights
| Right | Lets the holder |
|---|---|
| `matches.run.read` | Read runs, their team maker, preview, rosters and screenshots |
| `matches.run.manage` | Every button: run and take over, steps, teams, seeding, games, screenshots' decisions, the manual roster, cancel, delay, restart, next round, the lobby, messages and "ask the bot again" |

The tournament joins both to its `tournament_lead` and `tournament_crew` presets (#127); matches names no preset. A right counts only where admin may be reached (the event's admin access, as in pizza). Players need no right for their own screenshot of a match they play.

## The Run
`GET /api/matches/runs/{run_id}` and every `matches.run.*` and `matches.round.*` event carry the whole run as it is after the write (schema `Run`):

| Field | Meaning |
|---|---|
| `id`, `purpose`, `owner` | The run; `owner` is `{module, id}`: the owning module and its own id (a session's), or null |
| `game` | `{id, name}`: the games catalogue's id or null, and the name. "The same game" is the id, else the name |
| `mode` | `one_match` (placements from one game), `team_best_of_n` (the same sides over N maps), `solo_rounds` (solo over several rounds, summed or averaged) |
| `settings` | `team_size` (1 is solo), `best_of` and `final_best_of` (1, 3 or 5), `rounds` and `solo_scoring` (`sum` or `average`) for solo rounds, `template` (`single_elimination`, `double_elimination`, `heat`, or null: one match of every side), `third_place`, `reset_final`, `team_limit` (the caller's most sides, or null), `teams_per_match` `{min, max}` (the game's), `match_minutes`, `changeover_minutes` |
| `state` | `setup`, `locked` (from Lock), `done` (Score ready), `cancelled` |
| `runner` | `{user_id, name, since}` or null |
| `format`, `seed` | The core's built format and the run's seed (a string of digits), frozen at Lock (D18); null before |
| `seeding` | The sides in seed order: the crew's before Lock, the drawn one after |
| `steps` | The run's timeline (below) |
| `entrants` | `{id, user_id, discord_user_id, name}`: the owner's sign-ups, names as they were then |
| `teams`, `leftovers`, `keep_apart` | Teams `{id, number, name, formed_by, members: [{entrant_id, pinned}]}`; the entrants in no team; the keep-apart pairs of entrant ids |
| `rounds` | `{number, seed, opened_at, match_ids}`, each with its draw's seed |
| `matches` | `Match`: `{id, round, group, label, state, sides, runner, steps, games, winner, scored_at}`; `state` is `waiting`, `playing`, `scoring` or `scored`; a side is `{side_id, team_id, name, entrant_ids}` (in solo play the side is the entrant); `games` are `{number, result}` with side ids from 1st place down, as sent |
| `next_round_open` | Every match of the latest round is scored and the core has a next round |
| `rooms` | `{room_key, channel_id, name}`: the voice rooms the bot made (`lobby`, `team:<team id>`) |
| `requests` | `{id, kind, match_id, state, sent_at, answered_at}`: what the run asked of the bot, `sent` or `answered`; additively, a `moves` request has `not_moved`: the people of its answer who were in voice but not moved (`bot.voice_members.moved`), each a Person with `team` (or `null`) and `room` (`{room_key, channel_id, name}` or `null`), empty until answered, so the desk shows whom to move by hand (#1118) |
| `placements` | After Score ready: `{place, side_id, team_id, entrant_ids, people}`, `place` null for "took part" |
| `delay_minutes`, `restarts`, `cancel_reason`, `revision` and the times | `revision` grows with every write: consumers apply a run's events by it (E12) |

## The timeline
The schedule prepares, the game master advances ([design, section 5](../docs/briefs/step-7-tournament/decisions.md#5-the-session-flow-and-the-game-master)). Each step is `{step, state, taken_by, taken_at, undoable}`, `state` `pending`, `done` or `not_needed`.

| Run step | Does | Not needed |
|---|---|---|
| `move_to_lobby` | Asks the bot to move the entrants who are in voice to the lobby (not urgent). May be pressed again before Lock; optional | — |
| `take_roster` | Asks the bot for a roster snapshot of the lobby. May be pressed again before Lock; optional | — |
| `make_teams` | Confirms the teams: two or more, none empty, within `team_limit` | solo |
| `announce` | Asks for each team's room (where missing) and for the players' moves there; the bot DMs those not in voice their team and room | solo |
| `lock_and_start` | Builds and freezes the format and seed, sets the seed order, draws round 1 (its matches start), asks for the Lock roster (the team rooms, the lobby in solo). In a bracket, round 1's `announce` and `start` are taken with it | — |
| `start_scoring` | The run's one match goes to `scoring` | a bracket (per match) |
| `score_ready` | Needs every match decided; settles them, writes the placements, lets the rooms go | — |

A bracket match (template `single_elimination` or `double_elimination`) has its own steps `announce` (its sides' moves to their rooms), `start`, `start_scoring` and `score_ready` (needs its winner).

- **Order:** a step needs the steps before it done or not needed; `move_to_lobby` and `take_roster` are optional. Otherwise 409 `step_out_of_order` (the message names the step first), `step_done`, `step_not_needed`, `unknown_step`.
- **Undo until Lock:** `DELETE …/steps/{step}` takes back the run's latest done step (`undoable` marks it); a lobby roster it took goes with it. After Lock: 409 `run_locked`; only Cancel, Delay and Restart remain.
- **One transaction per step:** each press locks the run's row, so two presses are taken one after the other: the second gets 409 `step_done`. Every write carries an `Idempotency-Key`: the same key from the same caller within 24 hours answers as the first time and does nothing again (E2).
- **Cancel** (`POST …/cancel`, `reason`), **Delay** (`POST …/delay`, `minutes` 1–240: the owner moves its times by `delay_minutes`; the run keeps no clock), **Restart** (`POST …/restart`, `match_id`, or none while one match runs): the teams stay, the match's games go, it plays again.

## Who runs it
A run and each bracket match have a runner. `POST …/runner` ("Run this session") and `POST …/matches/{match_id}/runner` answer the run with `runner` and `previous`; while someone else runs it, 409 `runner_elsewhere` unless `take_over: true`. Every other button of a run someone else runs is 409 `runner_elsewhere`; pressing one of a run nobody runs makes the caller its runner. A match with its own runner is theirs; one without follows the run's.

## Teams
Before `make_teams` is taken (otherwise 409 `teams_made`; undo it to change them), in team modes only (409 `no_teams`):
- `POST …/teams/build` `{how: random|balanced}` re-rolls teams of `team_size`, as many as the entrants fill within `team_limit` (409 `too_few_players` under two). `balanced` is the core's balance suggestion: each player's strength from this event's settled runs of the same game (0–100 by place; someone new counts as the average of those known); `random` gives every player the same strength. Pinned players keep their team; who does not fit is a leftover, the latest sign-ups first. `formed_by` is `random` or `crew`; a change by hand makes it `crew`.
- `POST …/teams/swap` `{entrant_ids: [a, b]}` (two teams, or a team and the leftovers), `…/teams/place` `{entrant_id, team_id}` (null: back to the leftovers), `…/teams/pin` `{entrant_id, pinned}`.
- `POST …/keep-apart` `{pairs}` replaces the pairs; a pair naming one player twice is 400.
- `GET …/team-maker`: `strengths` by entrant, `known` (entrants with earlier results), `team_strengths`, `together` (pairs that share a team) and `suggested_apart`: the previous run of the same game's pairs among these entrants, a suggestion the crew applies with `keep-apart`, never applied by itself.

## Brackets and results
- **Seeding** (D13): the crew's order (`POST …/seeding` `{side_ids}`, every side once, before Lock), else by strength from earlier results in the same game, else random.
- **The format** at Lock: the template with `best_of`, `final_best_of`, `third_place`, `reset_final`; with no template, two sides play one match, three or more one heat. `team_limit` caps the sides (409 `over_limit`); the core refuses a format that cannot be (409 `bad_format`).
- **Games:** `POST …/matches/{match_id}/games` `{result}` records one game (side ids from 1st place down: at least the places the match's round records, a bracket match's winner, which the core checks and decides by; the rest of the order may follow, whole or in part (a 4-side heat that records 1 place may send 2), each of the match's sides at most once, and the order is kept as sent; 400 on a bad result); `PUT …/games/{number}` edits one before the match is scored. A decided match takes no more (409 `match_decided`); one not started or scored, 409 `match_not_started`, `match_scored`. In solo rounds a game lists the match's players, and the match is decided after `rounds` games.
- **Next round:** `POST …/rounds` once every match of the round is scored (409 `round_not_scored`); the core fills it from the results with its own stored seed; 409 `no_next_round` when the bracket is decided.
- **Placements** at Score ready: the core's bands (1 the champion, then the format's bands; null "took part"). Solo rounds sum or average each player's places (a missed game counts as that game's last place + 1 in a sum); ties share the place.

## Screenshots
`POST …/matches/{match_id}/screenshots` `{file, draft}` (201, `screenshot_id`): `file` is the uploader's reference to the image (the scoring page stores it, #128), `draft` up to 20 kB (the reader's placements). From the crew (`source` `crew`) or a player of the match (`player`; anyone else 409 `not_a_player`). Additive (#1274): `?as=player` sends it as a player whatever the caller's rights (a crew member who plays, from the tournament's hub); `as=crew`, or none, lets the caller's crew right pick the side, as before. Each is a `draft` until the runner decides it: `POST …/screenshots/{id}/decide` `{decision: saved|discarded}`. `GET …/matches/{match_id}/screenshots` lists them.

## Rosters
A roster snapshot (presence data) is `{id, kind, source, captured_at, rows}`: `kind` `lobby` (at "take the roster") or `lock`, `source` `bot` or `manual`; each row is `{entrant_id, person, status, room_key, dwell_seconds}` with `status` `present`, `missing` (signed up, not there) or `possible` (there, not signed up: never signed up by this; scoring decides). `GET …/rosters` lists a run's; `POST …/rosters` `{kind, present: [entrant ids], possible: [names]}` is the manual path.

## The Discord work
Each button that needs the bot sends what it asks for as an event; nothing waits for the answer, so a down bot never blocks a step (E3): the desk shows each request's state, "ask the bot again" (`POST …/requests/{request_id}/retry`) sends it once more, and the roster can be marked by hand. The requests (audience system, consumer the bot, #129) carry `run_id`, `revision`, `request_id` and `match_id`:

| Type | `data` besides those | The bot answers |
|---|---|---|
| `matches.run.rooms_requested` | `rooms` (list of `{room_key, name, team_id}`): voice rooms in the `match_voice` category; the lobby's `name` is in the event's language (admin's `language` setting, read when the lobby is asked for; English when it cannot be read): "<game> lobby", in Finnish "<game>: puhekanava", and a lobby already open or asked for keeps its name (#1666) | `bot.voice_channels.created` |
| `matches.run.moves_requested` | `urgent` (boolean), `moves` (list of `{person, team, to: {room_key, channel_id}}`, `team` only on an announce): move those in voice; with `urgent`, the others are told their team and room by Notify's `tournament` topic (#948), not by the bot. `channel_id` is null until the room's answer came: the bot uses the room it made for `room_key` | `bot.voice_members.moved` |
| `matches.run.roster_requested` | `kind` (`lobby` or `lock`), `channels` (list of `{room_key, channel_id, team_id}`) | `bot.voice_roster.captured` |
| `matches.run.messages_requested` | `messages` (list of `{person, team, to}`): re-send these urgent messages: Notify's (#948); the bot does not act on it | — |
| `matches.run.rooms_released` | `reason` (`finished` or `cancelled`), `channel_ids` | `bot.voice_channels.removed` |

Each answer names its request in `ref`: `{"module": "matches", "id": <request_id>}` ([events.md](events.md#bot)). Delivery is at least once: an answer to a request already answered changes nothing. A roster answer becomes a roster snapshot (`matches.run.roster_captured`).

## The preview
`GET /api/matches/runs/{run_id}/preview?team_sizes=5,4,2` (default: the run's team size; up to 8): for the run's entrants as they are now, per team size, the sides, the left over, `over_limit`, and every fitting format from the core with its `template`, `matches`, `rounds`, `byes` and `estimated_minutes`: each round's most games one after another (a round's matches play side by side) times `match_minutes`, with `changeover_minutes` between games.

## Internal: the owner's API
Under `/internal/matches/runs`, with the kit's service identity and `tenant_id` ([README.md](README.md#conventions)); only the purpose's owner (otherwise 409 `not_owner` on create, 404 on another's run):
- `POST` creates a run (201): `purpose`, `owner_id` (unique per owner; 409 `owner_id_taken`), `game`, `mode`, the settings, `entrants` (list of Person, [events.md](events.md#people-in-events)). Idempotent.
- `GET` lists the owner's runs (`owner_id` filters); `GET /{run_id}` reads one; `GET /{run_id}/preview` as above.
- `PATCH /{run_id}` changes the settings, mode or game before Lock; a new mode or team size drops the teams and resets `make_teams` and `announce`, and "not needed" follows the mode.
- `PUT /{run_id}/entrants` `{entrants}` replaces the entrants with the sign-ups as they are (latecomers until Lock, then 409 `run_locked`); one kept keeps its id, team and place.
- `POST /{run_id}/lobby` opens the lobby (the owner's schedule at about T−15); the crew has the same on the public API.
- `POST /{run_id}/cancel` `{reason}` cancels the run when the owner's session was cancelled or removed, as the crew's Cancel does (its rooms released, `matches.run.cancelled`).

## Errors
The body is the shared error ([README.md](README.md#conventions)). 400 `invalid_request`; 401 `not_signed_in`; 403 `missing_right`, `admin_access_restricted`; 404 `not_found`; 409 as named above, and `event_archived` (writes to an archived event's runs), `run_cancelled`, `run_settled`, `run_not_locked`, `run_locked`, `not_decided`, `which_match`, `match_not_running`, `teams_incomplete`, `not_in_team`, `too_many_pinned`, `too_few_sides`.

## Events (version 1)
Emitter `matches`, through the outbox, in each event's own stream. Audience: system (the owner turns them into its own events; rosters are presence data). Every `matches.run.*` and `matches.round.*` event carries `run` (Run); `matches.match.*` carry `run_id`, `revision` and `match` (Match).

| Type | When | `data` besides `run` |
|---|---|---|
| `matches.run.created` | The owner created a run | — |
| `matches.run.changed` | Settings, mode, game, entrants or seeding changed | `changed` (field names) |
| `matches.run.step_taken` / `.step_undone` | A step was taken or undone | `step`, `match_id` (null: the run's) |
| `matches.run.runner_changed` | Someone runs it now | `match_id`, `runner`, `previous` |
| `matches.run.teams_changed` | Teams or keep-apart pairs changed | — |
| `matches.run.locked` | Lock: format, seed, round 1 | — |
| `matches.run.delayed` | Delayed | `minutes` |
| `matches.run.cancelled` | Cancelled | `reason` |
| `matches.run.settled` | Score ready: the placements | — |
| `matches.run.roster_captured` | A roster snapshot was taken | `run_id`, `revision`, `roster` (instead of `run`) |
| `matches.round.opened` | A round's matches were drawn or filled | `round_number` |
| `matches.match.started`, `.scoring_started`, `.scored`, `.restarted` | A match's step | — |
| `matches.match.game_recorded` | A game was recorded or edited | `game_number` |

And the Discord requests above.

## Dev only: the test-run cleanup
Only while `LANSTAGE_VERSION` is `dev`, and only for the tournament's service identity: `POST /internal/matches/dev/cleanup` and `/dev/residue`, each with the test run's scope ([tournament.md](tournament.md#dev-only-the-test-run-cleanup), #1034; the operations: [common.openapi.yaml](common.openapi.yaml) `DevCleanup` and `DevResidue`). The cleanup removes the runs the tournament owns for the scope's sessions, with everything under them (entrants, teams, members, keep-apart, rounds, matches, games, steps, room requests, rooms, rosters, screenshots), their unsent events, and the idempotency rows of the simulated people or naming the run. The residue answers what is still there; both are safe to repeat.

## Data and privacy
Entrants, teams and placements name people as their owner signed them up; rosters are presence data and travel only on system events. `GET /api/matches/me/export` answers the caller's entrant rows, roster rows, screenshots, placements and `requests` (each request to the bot that names them, with only their own entries) at this event; `DELETE /api/matches/me` (204) removes them: a run in set-up drops the caller, a run that started keeps their slot as "Removed player" so its bracket stays whole ([README.md](README.md#privacy-export-and-delete)).

## Not in this contract
Tournaments, sign-up, season points and standings (#127); the scoring page, the reader and corrections after Score ready (#128); the bot's side (#129); pages; mini tournaments.
