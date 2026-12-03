# Tournament contract

The `tournament` module holds the season around the sessions ([step 7 plan](../docs/briefs/step-7-tournament.md#the-split), [design](../docs/briefs/step-7-tournament/decisions.md)): an event's **tournaments** (one by default, several allowed, each with its own standings), their **sessions** with solo sign-up, the crew page with the game master's timeline, **season points** and **standings**, the solo **grand final**, the **champions page**, rights, and the catalogue's `tournament.*` events ([events.md](events.md#tournament)). Each session is a run of the [`matches`](matches.md) module (purpose `tournament_session`, `owner.id` the session's id): the tournament creates it, keeps its entrants in step with the sign-ups, and derives its own events from the run's `matches.*` events, so Moments, Screen, Notify, the agenda and the bot keep reading `tournament.*` ([design, section 12](../docs/briefs/step-7-tournament/decisions.md#12-calls-the-lead-made-after-the-builder-check-for-the-po-to-check)). Scoring (the scoring page, the reader, awards given, corrections) is #128's; the bot's side is #129's. The machine-readable API is [tournament.openapi.yaml](tournament.openapi.yaml).

## Tenancy
Every tournament, session, sign-up and result belongs to one event (tenant), from the request's hostname ([tenants.md](tenants.md)); every table is per tenant under RLS. A clone reads the source event in its own context and writes the new one in its own.

## Rights
| Right | Lets the holder |
|---|---|
| `tournament.settings.write` | The tournament lead: tournaments and their settings (points, award types, the finals' size), sessions (create, change, remove), clone, the finalists, the champions' photos, the tie-break order, and changes to points after publishing |
| `tournament.crew.manage` | The crew: the crew page, run any session (with `matches.run.manage`), latecomers until Lock, removing a player, reopening and closing sign-up, delay, cancel, where and the lobby id, the join requests |

**Presets** (a name for a list of rights, as `screen_crew`, [admin.md](admin.md#granting-rights)):
- `tournament_lead`: `tournament.settings.write`, `tournament.crew.manage`, `matches.run.read`, `matches.run.manage`.
- `tournament_crew`: `tournament.crew.manage`, `matches.run.read`, `matches.run.manage`.

A crew right counts only where admin may be reached (the event's admin access, as in pizza). Reading tournaments, sessions, standings and the champions needs no sign-in (U15); signing up needs a member (below).

## Tournaments
`GET /api/tournament/tournaments` lists them, the default first. A **Tournament**: `id`, `name`, `is_default` (the first one made; one per event), `settings`, `revision`. `settings`:

| Field | Default | Meaning |
|---|---|---|
| `points` | `{"ranks": [3, 2], "rest": 1, "no_show": 0}` | Season points by place: `ranks[0]` for 1st, `ranks[1]` for 2nd, `rest` for everyone else who played (D2; the legacy table, and the bracket default: winners 3, losing finalists 2, everyone else 1) |
| `final_size` | `4` | How many finalists the standings propose for the grand final (gap 19) |
| `award_types` | `[]` | `{id, name, points}`: the awards the crew may give (#128 gives them) |
| `lobby_minutes` | `15` | The lobby opens by itself this long before a session starts |
| `last_call_minutes` | `30` | The last call and the "Remind me" reminder go out this long before sign-up closes |

- `POST /api/tournament/tournaments` (`name`, `settings`) → 201; `PATCH /api/tournament/tournaments/{tournament_id}` (`name`, `settings`, `reason`). A change of `points` recalculates every finished session's points and needs a `reason` (400 otherwise); the history keeps it. Right `tournament.settings.write`.
- **Clone** (D14): `POST /api/tournament/clone` with `source_tenant_id` and `shift_seconds`, on the new event's hostname, right `tournament.settings.write`. The module asks the tenants API (`GET /api/tenants/current/series`, with the caller's cookie) that both events are in one series and that the caller is an event admin of the source (otherwise 403 `missing_right`). Copies every tournament with its settings and every session that was not cancelled, its times plus `shift_seconds`, `scheduled`, with a new run; never sign-ups, teams, results, finalists or photos. Only into an event without tournaments (409 `tournament_not_empty`). Each copied session emits `tournament.session.added`.

## Sessions
A **Session** is the catalogue's ([events.md](events.md#tournament)) with these additive fields: `name` (the game's name and the `label`, for example "Demo Arena 5v5", gap 1), `label`, `tournament` (`{id, name}`, gap 3), `teams_left` (the sides not yet out: entrants or teams before Lock, then the sides still playing; gap 4), `registration_opens_at` (null: open once made), `registration_reopened_until` (gap 10), `last_call` (true from the last call until sign-up closes), `mode` and `settings` (as the run's: `team_size`, `template`, `best_of`, `final_best_of`, `third_place`, `reset_final`, `match_minutes`, `rounds`, `solo_scoring`; [matches.md](matches.md#the-run)), `show_preset` (a Moments preset name or null), `where` and `lobby_id` (optional, gap 6), `run_id`, `cancel_reason`, and `places` (the most players, or null: no limit, the default; U5: a full session says so, and a freed place is the next one's while sign-up is open; no waiting list).

- **Status:** `scheduled` → `registration_open` → `registration_closed` → `running` (the run's Lock) → `finished` (the run's Score ready); `cancelled` from any but `finished`. Check-in is presence here (being in the lobby or the score screenshot, D6), so `checkin_enabled` is always `false`, `checked_in_count` 0, the status never `checkin_open` and no `tournament.checkin.*` event is sent.
- **Modes** (a session setting): `one_match`, `team_best_of_n` (1, 3, 5) and `solo_rounds`; a bracket is `template` `single_elimination` or `double_elimination` (at most 8 sides: the run's `team_limit`), one heat is `heat`. `voice_plan` is `team` for teams, `none` for solo (the bot's one lobby).
- **The final** (`is_final`): solo (team size 1), no bracket; `one_match` or `solo_rounds`. Its players are the confirmed finalists (below), not sign-ups.
- **Game** (D15, D33, L6): `game.id` names a game of the event's catalogue (`GET /api/games/catalogue`, [games.md](games.md#the-catalogue); an unknown id is 400, and a games module that does not answer cannot refuse one), whose name the session takes and whose art the screens take from the catalogue (`art_url` null). For a game the catalogue lacks, `game.id` is null and `game.name` is the lead's; the module finds its art (a Steam store search by name) and keeps it as `game.art_url`, which the lead replaces with `game.art` in a write: a Steam store link or an https image link. A change that leaves the name keeps the art. The set-up form lists the catalogue's games in the catalogue's own order (the catalogue has no "featured" flag yet).
- `GET /api/tournament/sessions` (`tournament_id`, optional) lists sessions by `starts_at`; `GET /api/tournament/sessions/{session_id}` answers `session`, its `matches` (Match) and `results` (Result, once finished). No sign-in.
- `POST /api/tournament/sessions` (`tournament_id` (none: the default tournament, made with the first session), `game`, `label`, `places`, `starts_at`, `registration_opens_at`, `registration_closes_at` (default `starts_at` − 30 min), `ends_at`, `mode`, the settings, `show_preset`, `is_final`) → 201, and creates its run. `PATCH /api/tournament/sessions/{session_id}` changes any of them; the mode and settings only until Lock (409 `session_locked`). `DELETE /api/tournament/sessions/{session_id}` removes a session that is not running or finished (409 `session_started`), cancelling its run. Right `tournament.settings.write`. Times must keep `registration_closes_at` ≤ `starts_at` < `ends_at` (400).
- `GET /api/tournament/sessions/{session_id}/preview?team_sizes=` → the run's preview ([matches.md](matches.md#the-preview)) for the sign-ups as they are: the set-up shows it live. Right `tournament.settings.write` or `tournament.crew.manage`.

**The schedule prepares** (O1: a scheduler in each container, due work taken with `FOR UPDATE SKIP LOCKED`, so a restart or a second replica neither skips nor doubles it): sign-up opens at `registration_opens_at` (`tournament.registration.opened`); the last call goes out `last_call_minutes` before the close (`tournament.registration.last_call`, once per opening); sign-up closes at `registration_closes_at`, or at `registration_reopened_until` after a reopening (`tournament.registration.closed`); the lobby opens `lobby_minutes` before the start (matches' `POST …/lobby`). **The game master advances:** everything that moves people or locks something is a button of the run, on the crew page.

## Sign-up: solo, members only
- `PUT /api/tournament/sessions/{session_id}/registration/me` with `{registered: bool}` and an `Idempotency-Key` joins or leaves (gap 15): one tap, the same answer twice. Solo only, also for a team session (U2, U6). Only a **member** of the event (signed in with Discord on its hostname): signed out is 401 `not_signed_in` and someone who is not a member 403 `not_a_member`, each with `sign_in_url` in the error body, so the page shows a sign-in link, not a place (U12 B). Joining needs sign-up open (409 `registration_closed`; a final 409 `final_by_invitation`) and a free place (409 `session_full`; two people taking the last place at once get it one after the other, so one is told it is full); a join answers the session and `registered`.
- **"I can't make it"** (U7): leaving while sign-up is open frees the place at once; after the close the registration stays and is marked `cant_make_it` for the crew, who remove the player or keep them (`registered: false` answers `state: "cant_make_it"`). After Lock 409 `session_locked`.
- **Remind me** (gap 16): `PUT` and `DELETE /api/tournament/sessions/{session_id}/interest/me`. The last call's `user_ids` are the people who asked and have not joined.
- **Ask to join** (gap 16): after the close, `POST /api/tournament/sessions/{session_id}/join-requests` (201, once per person and session; 409 `already_registered`) emits `tournament.join_request.created` for the crew; `GET …/join-requests` lists them and `POST /api/tournament/join-requests/{request_id}/decide` (`decision` `accept` or `decline`) answers, an accept adding the player as a latecomer. Right `tournament.crew.manage`.
- **Latecomers and removals** until Lock: `POST /api/tournament/sessions/{session_id}/players` (`user_id`, `name`, `discord_user_id`) and `DELETE …/players/{user_id}`; `GET …/players` lists the sign-ups with their `state` (`registered`, `cant_make_it`), `added_by` and times. Right `tournament.crew.manage`. Every sign-up change puts the run's entrants in step (matches' `PUT …/entrants`).
- **Reopen and delay** (U19, E2, gaps 10–11): `POST …/registration/reopen` (`minutes`, 1–120) opens sign-up again until `registration_reopened_until` (`tournament.registration.reopened`); `POST …/registration/close` closes it now. `POST …/delay` (`minutes` 1–240, `scope` `session` or `following`: this session and the tournament's later ones that have not started) moves the times and emits `tournament.session.changed`. `POST …/cancel` (`reason`) cancels the session and its run. Right `tournament.crew.manage`. The run's own Delay and Cancel on the crew page reach the session the same way.
- **My sessions** (U4, U20): `GET /api/tournament/me/sessions` → `days` (each `date` in the event's zone and its `sessions`): per session the Session, `registered`, `state`, `interest`, `join_request` (`pending`, `accepted`, `declined` or null), `closing_soon` (sign-up closes within the last call), and `overlaps` (the ids of the caller's other sessions whose times overlap: a warning, never a block, E10).
- **Names are visible** in every tournament list (L7 B, L13): `name_hidden` does not apply here.

## The crew page
`/tournament/crew` (organiser shell, Run the event → Tournament; right `tournament.crew.manage` or `tournament.settings.write`) lists each tournament's sessions; each session opens as the game master's timeline ([plan-timeline](../docs/briefs/step-7-tournament/plan-timeline.svg)): sign-up and the lobby by the schedule, then the run's steps, each with its instructions, what it does, who took it and when, and its button; "not needed" for a mode that skips it; "Run this session", "Run by …" and Take over; Undo until Lock; a bracket's matches side by side, each with its steps and runner; the knobs; the team maker; the bot's answers with "Ask the bot again" and the roster by hand (E3). The page's buttons go to the matches API as the person pressing them, with their cookie and their own idempotency key, so matches checks their rights; the tournament's own knobs go to this API. At 1280 px and on a phone (U14). Its set-up form shows the preview live ([plan-bracket-preview](../docs/briefs/step-7-tournament/plan-bracket-preview.svg)). The hub's **My sessions** (`/tournament/`) is the player's page, at phone and desktop width.

## Season points and standings
- When a run's score is ready (`matches.run.settled`), each person of each placement gets the tournament's `points` for the place (`points_placing`; a no-show is #128's), plus awards (#128); the Result's `points` is the total. A cancelled session gives none (E9).
- **Standings** (D3): `GET /api/tournament/tournaments/{tournament_id}/standings` → `standings` (each `rank`, `tied`, `person`, `points`, `firsts`, `played`, `is_finalist`), `leaderboard_version`. The chain: points, more first places, more sessions played, then the order of the tie-break game the lead records (`PUT …/tie-break` with `user_ids`). A person is their user id; names are always shown. The final does not count toward the standings.
- **Changing points after publishing** (D2): a new `points` table recalculates every result, with the reason in the history; each changed session emits `tournament.result.corrected`, and the standings `tournament.leaderboard.changed`.
- `GET /api/tournament/tournaments/{tournament_id}/history` → the lead's and the scheduler's changes, newest first (D7). Right `tournament.settings.write` or `tournament.crew.manage`.

## The grand final and the champions
- `GET /api/tournament/tournaments/{tournament_id}/finalists` → `proposed` (the standings' first `final_size`, E5) and `confirmed` (with who confirmed and when). `PUT …/finalists` (`user_ids`) confirms them: the final session's players become exactly those, and the standings mark them `is_finalist`. A later change of the standings keeps the confirmed finalists until the lead confirms again (E5). Right `tournament.settings.write`.
- `GET /api/tournament/tournaments/{tournament_id}/champions` (no sign-in) → the final's top three with its `photos`, and each finished session's winners (U16). `PUT …/photos/{slot}` (`winner`, `second`, `third` or `moment`, D9) takes a JPEG, PNG or WebP body, re-encoded without its metadata, in the event's files volume within its quota; any time, also after the event; `DELETE` removes it. Right `tournament.settings.write`. `GET /api/tournament/photos/{photo_id}` serves one.

## The Match and the Result
The catalogue's Match ([events.md](events.md#tournament)) with `round` (the bracket's round, 1 otherwise), `voice_channels` (the names of the rooms the run asked the bot for: the match's team rooms, or the lobby in solo; gap 5), `where` and `lobby_id` (gap 6). A session that is not a bracket has one match, `<session_id>-m1`, labelled with the game's name; a bracket's matches are the run's, from Lock on. The Result: the catalogue's with `name` (the team's or the player's, gap 2), `points_placing` and `awards` (a list of `{id, name, points}`, gap 12).

## Events (version 1)
Emitter `tournament`, through the outbox, in each event's own stream; the catalogue lists them ([events.md](events.md#tournament)). What sends them:

| Event | When |
|---|---|
| `tournament.session.added`, `.changed`, `.cancelled`, `.removed` | A session made, changed (also moved, reopened, its matches, its status), cancelled or removed |
| `tournament.registration.opened`, `.closed`, `.reopened`, `.last_call` | By the schedule, or the crew's reopen and close |
| `tournament.player.registered`, `.unregistered` | Each sign-up change, the crew's too |
| `tournament.match.called` | The run's or a bracket match's Announce; for a run without Announce (solo), Lock |
| `tournament.match.started` | `matches.match.started` |
| `tournament.round.started` | A bracket round's matches drawn or filled (`matches.round.opened`) |
| `tournament.scoring.started` | `matches.match.scoring_started` (system) |
| `tournament.match.finished` | `matches.match.scored`: a bracket match with its two places; a session's one match with the run's placements and their season points |
| `tournament.result.corrected` | Points recalculated after publishing |
| `tournament.leaderboard.changed` | (with `tournament_id`, additive: an event may hold several tournaments) Standings changed: a session finished, points recalculated, finalists confirmed, the tie-break recorded |
| `tournament.join_request.created` | Someone asked to join after the close |

Applied by the run's `revision`, each `matches.*` event once (E12). The additive events' `data`:
- `tournament.registration.reopened`: `session` (Session), `until` (time), `actor_user_id`. Event-wide, `public`.
- `tournament.registration.last_call`: `session` (Session), `closes_at` (time), `user_ids` and `people`: who asked to be reminded and has not joined. `session` event-wide, `public`; `user_ids`, `people` personal.
- `tournament.join_request.created`: `session_id`, `request_id`, `person` (Person). Audience: crew.

## Errors
The shared error body ([README.md](README.md#conventions)). 400 `invalid_request`; 401 `not_signed_in`; 403 `missing_right`, `admin_access_restricted`, `not_a_member`; 404 `not_found`; 409 `event_archived`, `registration_closed`, `session_locked`, `session_started`, `session_cancelled`, `final_by_invitation`, `session_full`, `already_registered`, `tournament_not_empty`; 413 `storage_quota_exceeded`, `file_too_large`; 415 `unsupported_media_type`; 502 `matches_unavailable` (the run could not be reached: nothing was changed).

## Data and privacy
Sign-ups, interests, join requests, results and finalists name people as they signed up; names are public in tournament lists. `GET /api/tournament/me/export` answers the caller's registrations, interests, join requests, results and finalist rows at this event; `DELETE /api/tournament/me` (204, any status of the event) drops their sign-ups to sessions not yet locked (and the runs' entrants with them), interests and join requests, and keeps their results and finalist rows as "Removed player", so points, counts and totals stay ([README.md](README.md#privacy-export-and-delete), D16). Champion photos are the crew's own photos of the event (D9); the lead deletes one on request.
