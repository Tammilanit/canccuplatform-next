# Games contract

The games people play at an event: the game catalogue, how a Discord activity is matched to a game, and surges (many people starting one game at once). The `games` module owns it. This part is what the screen, the bot and Notify need first. Competitions are not part of it: rosters, rounds and Play sessions belong to Tournament, and the mini tourney's seasons, brackets and team builder to the Finals app, an external app each event connects ([finals.md](finals.md), [0030](../docs/decisions/0030-finals-integrated-one-tourney-core.md), points 4 and 5).

**Machine-readable API: [games.openapi.yaml](games.openapi.yaml)** (OpenAPI 3.1). It is the source for paths, fields and status codes; this file explains them and adds the rules and events. Conventions (field names, times, error body): [README.md](README.md#conventions).

## Tenancy
- **Discord's list** is one list for the whole platform: Discord's list of detectable applications (`GET /api/v10/applications/detectable`), which the module keeps in one cache, refreshed daily; while a refresh fails, the last good list stays. It belongs to no event, and no API writes it.
- Everything else is per event, which is one tenant ([0013](../docs/decisions/0013-multi-tenant-core.md)): the event's games and what moderators changed on them (hidden, merged, names, identifiers, cover art). Those rows carry `tenant_id` under row-level security. The tenant comes from the request's hostname.
- So an event admin changes only their own event's catalogue: hiding or merging at one event never changes another.
- Events go to the tenant's stream `t:<tenant>:events:games`. An archived event's catalogue is read-only: writes get 409 `event_archived`.

## The catalogue
**The catalogue is Discord's list, and nothing else.** A game exists on the platform only as an entry of Discord's list: nobody adds one, by hand or by typing its name. An event's catalogue holds the listed games that entered it: a listed game enters when an activity at the event first matches it. Each is a `Game` in the OpenAPI file:

| Field | Meaning |
|---|---|
| `id` | Game id, given by the module |
| `name` | Text for people ("Racing League"): Discord's name for the listed game, unless a moderator renamed it at this event |
| `discord.application_ids` | The application ids Discord's list has for this game (snowflakes as strings), with those a merge or a moderator added at this event. The surest match |
| `discord.name_aliases` | The game's names on Discord's list (its name and aliases), with those a merge or a moderator added at this event; matched when an activity's application id is on no game, compared case-insensitively after trimming |
| `store_ids` | Optional store ids: `steam` (app id), `epic`, `gog`, `battle_net`, `riot`. Used for cover art and links |
| `cover_url` | Optional cover art, served by the module; resolved from the store ids (Steam first) or uploaded by an event admin |
| `status` | `active`, `hidden` (not offered to follow, never surges) or `merged` (see Moderation) |
| `merged_into` | For `merged`: the game it was merged into |
| `revision` | +1 on every change at this event; for optimistic concurrency |

- **Matching an activity:** first its application id, when a game of the list has it; else its name, when it equals a listed game's name or one of its aliases, case-insensitively after trimming. Everything else is **not a game**: it is not stored, counted, listed or shown anywhere on the platform. A hidden or merged game never matches; an activity whose identifiers moved to another game by a merge matches that game.
- `GET /api/games/catalogue?q=` → `{"catalogue_version", "games"}`: the active games, filtered by name or alias when `q` is given. Readable by whoever the event's info-page mode lets in ([tenants.md](tenants.md#info-page-mode)). With right `games.catalogue.moderate`, `include_hidden=true` adds hidden and merged games.
- `GET /api/games/catalogue/{game_id}` → one game, also a merged one (so a client holding an old id follows `merged_into`); 404 `not_found` for a hidden one without the right.
- **`catalogue_version`** goes up by one on every change of the event's catalogue.

## Moderation
Right `games.catalogue.moderate` (event admins hold it through their role). Every change below is written to the audit log through `POST /internal/tenants/audit` in the same request ([tenants.md](tenants.md#audit-log)), with what changed.

- `PATCH /api/games/catalogue/{game_id}` with `revision`: the game's name, store ids and cover at this event, and identifiers added to those Discord's list has (which stay). A stale `revision` is 409 `version_conflict`; an identifier already on another game is 409 `identifier_taken`. Emits `games.game.changed`.
- **Hide:** `PATCH` with `status: hidden` (and `active` to undo). A hidden game is not offered to follow, never surges, and keeps its follows in Notify for when it comes back. Its `games.game.changed` carries only `game_id`, `status` and `changed`, never the game, so an entry a moderator removed is not broadcast again.
- **Merge duplicates:** `POST /api/games/catalogue/{game_id}/merge` with `into` and `revision`. Any game of the event's catalogue merges into any other active game of it (otherwise 409 `game_not_active`), two games of Discord's list too (a launcher and its game). Its identifiers move to the target at this event, it becomes `merged` with `merged_into`, and the module emits `games.game.merged`, on which Notify moves its followers to the target ([notify.md](notify.md#per-person-channels-and-follows)). Merging is final: any `PATCH` or merge of a merged game is 409 `game_merged`.
- `PUT /api/games/catalogue/{game_id}/cover` uploads cover art (PNG, JPEG or WebP, at most 2 MB) into the shared files volume.

## Following a game
Following is a Notify follow on the `game` topic, `PUT /api/notify/me/follows/game/{game_id}` ([notify.md](notify.md#per-person-channels-and-follows)): the games module keeps no list of who follows what, so a person's follows live with their other notification choices, are exported and deleted with them, and need no second privacy path. The hub lists the catalogue from this API and the follows from Notify.

## Surges
A surge is the moment many people at the event start the same game. It feeds the `game` topic in Notify (people who follow the game) and the screen's hot-game banner.

- **Input:** the bot module reports the "playing" activities of the event's Discord members as counts per activity (application id, name, players), every interval; the bot contract fixes the event (provisional: `bot.activities.counted`). Counts only, never who: every member but bots is counted.
- The module matches each activity to a game and adds up the players per game.
- **Start:** when a game's players reach `surge_threshold` and the game is not cooling down, the module emits `games.surge.started` and the game's cool-down of `surge_cooldown_minutes` begins: no new surge for that game until it ends.
- **End:** when the players stay below the threshold for two intervals in a row, the module emits `games.surge.ended`.
- Hidden and merged games never surge, nor does an activity that is not a game.
- Surge events carry counts only. Who plays the game is read from the bot's read API with the game's id ([bot.md](bot.md#who-plays-what)), by callers allowed to see it.

## Settings
Per event, through the admin settings API (module `games`). Everything here is optional per event.

| Key | Type | Default | Meaning |
|---|---|---|---|
| `surges` | boolean | `true` | Detect surges at all |
| `surge_threshold` | integer, 2–500 | `4` | Players on one game that start a surge |
| `surge_cooldown_minutes` | integer, 1–1440 | `15` | Minutes after a surge starts before that game can surge again |

## Rights
`games.catalogue.moderate` (edit, hide, merge, identifiers, cover art, see hidden games).

## Events (version 1)
Envelope, naming and transport: [admin.md](admin.md#events). Listed in the catalog: [events.md](events.md).

| Type | When | Audience | `data` |
|---|---|---|---|
| `games.game.added` | A game of Discord's list entered the event's catalogue | event-wide, `public` | `game`, `catalogue_version`, `actor_user_id` (`null` when an activity brought it in) |
| `games.game.changed` | A game was edited, hidden or shown again | event-wide, `public` | `game` (absent when the game was hidden: then `game_id` and `status` instead), `changed` (field names), `catalogue_version`, `actor_user_id` |
| `games.game.merged` | A game was merged into another | event-wide, `public` | `game_id`, `into_game_id`, `catalogue_version`, `actor_user_id` |
| `games.surge.started` | Players on one game reached the threshold | event-wide, `public` | `game` (`id`, `name`, `cover_url`), `players`, `threshold` |
| `games.surge.ended` | A surge ended | event-wide, `public` | `game` (`id`, `name`), `players` |

`game` is the whole game as `GET /api/games/catalogue/{game_id}` returns it. The audience of these events is `public` because the game is; consumers never show `actor_user_id` to people.

## Not in this contract
Each game's competition rules (they wait with mini tournaments until after version 1, [0031](../docs/decisions/0031-mini-tournaments-after-v1-day-schedules.md)), rosters, rounds and Play sessions (Tournament's, [0030](../docs/decisions/0030-finals-integrated-one-tourney-core.md)), LFG (in the backlog; the `game` topic in Notify already lists `games.lfg.opened` for when it exists), and how the bot reads presence (the bot contract).
