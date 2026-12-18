# Games contract

The games people play at an event: the game catalogue, how a Discord activity is matched to a game, and surges (many people starting one game at once). The `games` module owns it. This part is what the screen, the bot and Notify need first. Competitions are not part of it: rosters, rounds and Play sessions belong to Tournament, and the mini tourney's seasons, brackets and team builder to the Finals app, an external app each event connects ([finals.md](finals.md), [0030](../docs/decisions/0030-finals-integrated-one-tourney-core.md), points 4 and 5).

**Machine-readable API: [games.openapi.yaml](games.openapi.yaml)** (OpenAPI 3.1). It is the source for paths, fields and status codes; this file explains them and adds the rules and events. Conventions (field names, times, error body): [README.md](README.md#conventions).

## Tenancy
- **Discord's list** is one list for the whole platform: Discord's list of detectable applications (`GET /api/v10/applications/detectable`, no auth), which the module keeps in one cache, refreshed at start and then daily; while a refresh fails (an error, or an answer that is empty or not a list), the last good list stays, and the next try comes within the hour. It belongs to no event, and no API writes it. A stack may name a stand-in file instead (the demo event's `events/demo/games-list.json`, invented games with clearly fake ids; CI never fetches the real list).
- Everything else is per event, which is one tenant ([0013](../docs/decisions/0013-multi-tenant-core.md)): the event's games and what moderators changed on them (hidden, merged, names, identifiers, cover art), the art copies, the notes, the store links and wiki choices, and the event's wiki setting. Those rows carry `tenant_id` under row-level security. The tenant comes from the request's hostname.
- So an event admin changes only their own event's catalogue: hiding or merging at one event never changes another.
- Events go to the tenant's stream `t:<tenant>:events:games`. An archived event's catalogue is read-only: writes get 409 `event_archived`, and no activity brings a game in (E9).

## The catalogue
**The catalogue is Discord's list, and nothing else.** A game exists on the platform only as an entry of Discord's list: nobody adds one, by hand or by typing its name. An event's catalogue holds the listed games that entered it: a listed game enters when an activity at the event first matches it, when it is made a [Main game](#main-games) or when it is [ignored](#ignore). Nothing else ever becomes an entry; an event holds at most 5,000 (O3: no LAN reaches it; past it nothing new enters). Each is a `Game` in the OpenAPI file:

| Field | Meaning |
|---|---|
| `id` | Game id: `g_` and the application id of the game's entry on Discord's list (`g_100000000000000001`). It is fixed by that id: the same at every event, before and after anyone plays it, so a follow, Tournament's game and a clone all hold |
| `name` | Text for people ("Racing League"): Discord's name for the listed game, unless a moderator renamed it at this event |
| `discord.application_ids` | The application ids Discord's list has for this game (snowflakes as strings), with those a merge or a moderator added at this event. The surest match |
| `discord.name_aliases` | The game's names on Discord's list (its name and aliases), with those a merge or a moderator added at this event; matched when an activity's application id is on no game, compared case-insensitively after trimming |
| `store_ids` | Optional store ids: `steam` (app id), `epic`, `gog`, `battle_net`, `riot`. Used for cover art and links |
| `cover_url` | The large picture of [Art](#art) (`art.cover.url`), or `null` when there is none; never the icon. Served by the module from the event's hostname, so Tournament, Moments and Screen read the better art as they are |
| `art` | `icon` and `cover`, each `{url, width, height}` or `null` (additive, #1264): the copies on the event's files, with their own size ([Art](#art)) |
| `store_links` | `[{store, url}]` (additive, #1264): the organiser's own links when set (`store_links_own`), else those from Discord's list ([Links and notes](#links-and-notes)) |
| `wiki` | `{url, source, lan}` or `null` (additive, #1264): the game's wiki link; `wiki_choice` is the crew's choice, `pattern`, `own` or `none` ([The wiki link](#the-wiki-link)) |
| `has_note` | Whether the game has a note at this event (additive, #1264); the text is read only through its own route ([Links and notes](#links-and-notes)) |
| `status` | `active`, `hidden` (not offered to follow, never surges) or `merged` (see Moderation) |
| `merged_into` | For `merged`: the game it was merged into |
| `revision` | +1 on every change at this event; for optimistic concurrency |

- **Matching an activity:** first its application id, when a game of the list has it; else its name, when it equals a listed game's name or one of its aliases, case-insensitively after trimming. Everything else is **not a game**: it is not stored, counted, listed or shown anywhere on the platform. A hidden or merged game never matches; an activity whose identifiers moved to another game by a merge matches that game.
- `GET /api/games/catalogue` → `{"catalogue_version", "featured", "games"}`: the event's active games in [the order](#the-order), and `featured`, the ids of its Main games in their order (additive, #1262). Readable by whoever the event's info-page mode lets in ([tenants.md](tenants.md#info-page-mode)). With right `games.catalogue.moderate` or `games.ignore.write`, `include_hidden=true` adds hidden and merged games, in the same order.
- **Search** (additive, #1262): `GET /api/games/catalogue?q=` searches **Discord's list**, for organisers and attendees alike, by name and alias (case-insensitively, the text anywhere in them) → `{"catalogue_version", "games", "next_offset"}`: the closest names first (the same name, then a name that starts so, then the rest by name), paged by `limit` (1–100, default 50) and `offset`; `next_offset` is the next page's offset, or `null` on the last. It finds only listed games: each is the event's entry, or, for a listed game that has not entered the event, the game as it would enter (`status: active`, `revision: 1`). Ignored and merged games are left out unless `include_hidden=true` (with the right above).
- `GET /api/games/catalogue/{game_id}` → one game, also a merged one (so a client holding an old id follows `merged_into`), and also a listed game nobody has brought in yet (so a follow made from the search shows its game); 404 `not_found` for an id on neither, and for a hidden one without one of the rights above.
- **`catalogue_version`** goes up by one on every change of the event's catalogue: an entry, an edit, an ignore or un-ignore, a merge, a change of Main games, a rename by the daily refresh, a clone.
- **The cache** (O4): the ordered catalogue and each search page are kept in Valkey per event and `catalogue_version`, for a minute, so player-time moves the order between changes; a cache that does not answer is a miss.

## Main games
**Main games** (`featured`, U9 B) are the organiser's ordered list, with no cap. They lead wherever people pick or browse games: the hub, following, Tournament's picker.
- `PUT /api/games/featured` with `{"game_ids": [...]}` (right `games.catalogue.moderate`): the whole list in its order, replacing the one before; `[]` clears it. A listed game that has not entered the event enters (`games.game.added`, with the organiser as `actor_user_id`); an id on neither the event nor the list is 404 `not_found`, an ignored or merged one 409 `game_not_active`. Answers the catalogue as `GET /api/games/catalogue` does. Audited (`games.featured.set`, the old and the new list); it emits no event of its own: `catalogue_version` moves.
- An ignored game leaves Main games; a merged one does too.

## The order
`GET /api/games/catalogue` lists the games in this order (D4, D6, D9 A), which Tournament's picker reads as it is:
1. Main games, in their order;
2. then player-time at this event, most first: the bot's player-minutes per game since the statistics' reset ([bot.md](bot.md#counts), `GET /internal/bot/games/played`), the window aside;
3. then followers, most first: Notify's counts per game ([notify.md](notify.md#follower-counts));
4. then the previous event's order, as the clone took it (its snapshot): what orders a new event before anyone plays;
5. then the name.

A read that does not answer drops its key and the order goes on with the rest (E2). **The statistics' reset** (E8): player-time counts from the bot's reset, so a trial before the event leaves the order when the organiser resets the statistics; entries made in the trial stay (they are games, not counts) for an organiser to ignore.

## Ignore
The **ignore list** leaves a game out of every game count, list, board and surge on the platform: an ignored game is left out of the bot's reads too ([bot.md](bot.md#counts)), and its activity never brings it back (E4). It is needed with Discord's list because the list holds things that are not games at a LAN (a launcher, a drawing tool). Right `games.ignore.write`: event admins hold it through their role, and the crew presets `screen_crew`, `moments_crew` and `tournament_crew` carry it ([screen.md](screen.md#rights), [moments.md](moments.md#rights), [tournament.md](tournament.md#rights)).
- `PUT /api/games/catalogue/{game_id}/ignored` ignores a game, `DELETE` un-ignores it; each answers the game. A listed game that has not entered the event enters ignored. Ignoring an ignored game, or un-ignoring an active one, changes nothing; a merged game is 409 `game_merged`.
- An ignored game keeps **`status: hidden`**, so every matcher keeps its rule: it never matches, never surges, is never offered to follow, and keeps its follows in Notify for when it comes back. `PATCH` with `status: hidden` or `active` alone (and `revision`) is the same ignore or un-ignore, with either right.
- Un-ignore restores the game, its past hours included: the bot keeps the raw minute counts and only its reads leave the game out.
- Each ignore and un-ignore is audited (`games.game.ignored`, `games.game.unignored`) and emits `games.game.ignored` or `games.game.unignored`, besides `games.game.changed`.

## Moderation
Right `games.catalogue.moderate` (event admins hold it through their role); hiding and showing again also with `games.ignore.write` ([Ignore](#ignore)). Every change below is written to the audit log through `POST /internal/tenants/audit` in the same request ([tenants.md](tenants.md#audit-log)), with what changed.

- `PATCH /api/games/catalogue/{game_id}` with `revision`: the game's name, store ids and cover at this event, and identifiers added to those Discord's list has (which stay). A stale `revision` is 409 `version_conflict`; an identifier already on another game is 409 `identifier_taken`. Emits `games.game.changed`.
- **Hide:** `PATCH` with `status: hidden` (and `active` to undo): [Ignore](#ignore). A hidden game is not offered to follow, never surges, and keeps its follows in Notify for when it comes back. Its `games.game.changed` carries only `game_id`, `status` and `changed`, never the game, so an entry a moderator removed is not broadcast again.
- **Names** (E6 A): an entry carries Discord's name, which the daily refresh renames; a name a moderator set at this event wins and stays.
- **Merge duplicates:** `POST /api/games/catalogue/{game_id}/merge` with `into` and `revision`. Any game of the event's catalogue merges into any other active game of it (otherwise 409 `game_not_active`), two games of Discord's list too (a launcher and its game). Its identifiers move to the target at this event, it becomes `merged` with `merged_into`, and the module emits `games.game.merged`, on which Notify moves its followers to the target ([notify.md](notify.md#per-person-channels-and-follows)). Merging is final: any `PATCH` or merge of a merged game is 409 `game_merged`.
- `PUT /api/games/catalogue/{game_id}/cover` uploads cover art (PNG, JPEG or WebP, at most 2 MB): the organiser replaces the game's large picture at this event ([Art](#art)). Emits `games.game.changed` with `changed: ["cover_url"]`.
- `PATCH` with `store_links` sets the organiser's own store links (at most 5, each `{store, url}`, https); `null` brings back the list's (additive, #1264).

## Art
Every game carries art that holds up wherever it is drawn (the L3 note, D7; additive, #1264). The **art order** is one implementation in kit-ts (`@canccu/kit/art`), which Tournament's art copy uses too:
- **Lists** use the square **icon**: Discord's application icon from the list.
- **Heroes, cards and banners** use the **large picture**: Steam's `library_hero.jpg` (3840×1240), then its `capsule_616x353.jpg`, through the list's Steam sku (an organiser's `store_ids.steam` wins), then Discord's cover image. A game without any has no large picture: `art.cover` and `cover_url` are `null`, never the icon, so nothing upscales an icon.
- **Each picture carries its own width** (`art.icon`, `art.cover`: `{url, width, height}`), so a face uses it only where the drawn width is at most 1.5 times that width; when nothing is big enough it draws the generated per-game art with the icon at its real size (widgets.md).
- **Copied once** to the event's files (`<tenant>/games/art/`), re-encoded as WebP (the large picture within 2560 px, the icon within 512 px), counted on the event's quota ([tenants.md](tenants.md#event-storage)), served at `/api/games/art/<file>` from the event's hostname, since screens and pages read images only from it. A game's art is looked for when it enters; a source that answers nothing is tried again later, a few times, and a full quota or a failed write again once it is cleaned up. A copy is written in steps (the row with its bytes reserved, then the file, then the row ready), and a copy left behind by a failure, or replaced, is removed and its bytes given back by the module's sweep.
- **The organiser replaces** a game's large picture with `PUT …/cover` ([Moderation](#moderation)); the sweep never replaces it.
- A search result for a listed game that has not entered the event has no art (`art` both `null`): only the event's entries are copied.
- A stack on a stand-in list (the demo's `events/demo/games-list.json`, invented games with fake ids) fetches no art: a fake Steam id may be a real game's.

## Links and notes
Additive, #1264.
- **Store links** come from the list's `third_party_skus`, one per store: Steam is `https://store.steampowered.com/app/<id>`; Xbox (Discord's `xbox` and `microsoft` skus) `https://www.xbox.com/games/store/x/<id>`; Google Play `https://play.google.com/store/apps/details?id=<id>`. Another store is offered only where its link form resolves to a real page: Epic's skus are not page slugs, and Ubisoft's and Battle.net's ids have no page form, so none are built. The organiser's own links (`PATCH` with `store_links`, right `games.catalogue.moderate`) replace the list's; the clone copies them.
- **Game notes:** a Markdown note per game and event, at most 4000 characters, for what the crew tells players (server addresses, passwords, per-game instructions). `PUT /api/games/catalogue/{game_id}/note` with `{"note"}` (right `games.notes.write`; `""` clears it; a listed game not entered yet enters). Every save is audited (`games.note.saved`: who, and the note's length, never its text) and emits `games.game.changed` with `changed: ["note"]` and the game, which says only `has_note`.
- **Who reads a note:** only a signed-in member of the event, through `GET /api/games/catalogue/{game_id}/note` → `{"game_id", "note", "updated_at"}`: a guest is 401 `not_signed_in`, anyone else 403 `not_a_member`. A note is in no `Game`, no catalogue read and no event payload, never on the screens; an event says at most that a note exists (`has_note`).

## The wiki link
Additive, #1264 (round 3). No wiki software is assumed and no wiki API is used.
- **The event's setting**, read and written under the module's settings rights: `GET /api/games/wiki` (right `admin.settings.read`, `games.settings.read` or `admin.settings.write`) and `PUT /api/games/wiki` (right `admin.settings.write`) → a `WikiSetting`: the wiki's main page (`main_url`), one example game page (`example_url`) with the game it shows (`example_game_id`), and the page `pattern` with `{Game_Name}`. From the example, the module finds the game's name in the address and builds the pattern; when the name is not there, the save is 422 `pattern_not_found` and the organiser types the pattern (`pattern`, holding `{Game_Name}` once). A stale `revision` is 409 `version_conflict`. Audited (`games.wiki.changed`).
- **The name in wiki style:** spaces become `_`, the first letter a capital, every other character URL-encoded. The generated link is the pattern with that name: the same every time for the same pattern and name.
- **Each game** shows the generated link (`wiki.source: pattern`). The crew (right `games.notes.write`) may replace it with another address (`PUT /api/games/catalogue/{game_id}/wiki` with `{"url"}`, `source: own`) or set "no wiki page" (`{"none": true}`); `DELETE` brings the generated link back. Audited; emits `games.game.changed` with `changed: ["wiki"]`.
- **Fallbacks:** with no pattern, or "no wiki page", the link opens the main page ("Our wiki", `source: main`). With no main page there is no link (`wiki: null`).
- **The wiki check:** once a day, and when the setting changes, each generated link of the event's listed games gets a plain GET: no credentials, no redirect followed, the status code only (nothing of the page is kept), through the outbound address guard (kit-ts `checkOutbound`, the TypeScript side of tenants' guard: https on 443, every address the name resolves to public, the platform's own hostnames refused, the connection to the very address checked), one page a second per event. A clear 404 or 410 makes that game fall back to the main page; any other answer that is not a page (a 500, a timeout, a refused connection, no address) is unknown and keeps the last result, and a game never checked keeps its generated link.
- **LAN wikis:** the module resolves the wiki's hostname. A private address (RFC 1918, CGNAT, link-local, ULA, Tailscale) is reported in the setting (`lan`: "Your wiki is on the event's LAN: pages aren't checked") and on each link (`wiki.lan`: "Opens on the event's LAN"). A private address is never fetched unless a superadmin approved that exact hostname for the event ([tenants.md](tenants.md#superadmin), `lan_approved`); then the same GET runs at the private address (http allowed), with a short timeout. Link-local addresses, loopback, multicast and the like are never fetched.

## Following a game
Following is a Notify follow on the `game` topic, `PUT /api/notify/me/follows/game/{game_id}` ([notify.md](notify.md#per-person-channels-and-follows)), of any listed game, played at the event or not: since a game's id is fixed by Discord's list, a follow of a game nobody has played yet matches it once it is counted, and does not bring it into the event's catalogue. The games module keeps no list of who follows what, so a person's follows live with their other notification choices, are exported and deleted with them, and need no second privacy path. The hub lists the catalogue from this API and the follows from Notify.

## Surges
A surge is the moment many people at the event start the same game. It feeds the `game` topic in Notify (people who follow the game) and the hall's hot game (Moments' `hot_game` rule, [moments.md](moments.md)).

- **Input:** the bot reports the "playing" activities of the event's Discord members as counts per activity (application id, name, players) every minute, `bot.activities.counted` ([bot.md](bot.md#counts)). Counts only, never who: every member but bots is counted.
- The module matches each activity to a game as [The catalogue](#the-catalogue) says and adds up the players per active game. Each counted minute is kept for 48 hours, counts only: the rise's ground and [the preview](#the-preview). A minute counts once, also when it comes twice or to two containers.
- **Start, the rising rule** (U4 B, #1263): a game starts a surge when its players reach `surge_threshold` **and** rose by at least `surge_rise` within the last 10 minutes (from the fewest players of the minutes counted in that window, a game absent from a minute at 0), and it is not cooling down. With `surge_rise` off, the threshold alone starts it. With nothing counted in the last 10 minutes (the first minute, or after a gap), or the game counted in none of them (just un-ignored, say), there is nothing to rise from, so nothing starts unless `surge_rise` is off. The module emits `games.surge.started`, and the game's cool-down of `surge_cooldown_minutes` begins at the start: no new surge for that game while it surges or until the cool-down ends.
- **End:** when the players stay below the threshold for two counted minutes in a row, the module emits `games.surge.ended`. A gap in the counts (the bot or Discord down, E3) neither starts nor ends a surge: it ends only once counts come back low.
- `surges` off: nothing new starts; a surge on still ends by the rule. While admin's settings cannot be read the minute is kept and nothing starts or ends.
- Hidden (ignored) and merged games never surge, nor does an activity that is not a game (E3, E4).
- Surge events carry counts only. Who plays the game is read from the bot's read API with the game's id ([bot.md](bot.md#who-plays-what)), by callers allowed to see it.

### The game topic
The module registers Notify's `game` topic at start (D11; the registration in full: [notify.md](notify.md#topics-and-sources)): entity `game`, whose follows move on `games.game.merged`. On `games.surge.started` the game's followers among the event's members (U5) get "<game> is hot", "<n> playing right now. Join them?", as text (Notify shows no images, L4), linking to the game's page in the hub, `/games/{game_id}` (the Games pages serve it). Since a game's id is fixed by Discord's list, this includes people who follow it from the search without it ever being played here. Guests and other events' people never get it. It expires when the surge ends (`games.surge.ended`) or after 30 minutes, whichever is first (U6), so quiet hours and the hourly cap never deliver a stale "is hot".

### The preview
`GET /api/games/surges/preview` (O2, #1263; right `games.catalogue.moderate`) answers which games would have surged in the last 24 hours under given settings, for the organiser page: the minutes kept are replayed through the rule. Query `threshold` (2–500), `rise` (`off`, `2` or `4`) and `cooldown_minutes` (1–1440), each optional: a missing one is the event's own setting; surges count as on. → `{"from", "to", "threshold", "rise", "cooldown_minutes", "games", "surges"}`: `games` lists each game that would have surged with its `surges` count (most first, then by name); `surges` each surge in time order, `{"game": {"id", "name"}, "started_at", "ended_at" (null while it would still be on), "players"}`. A game ignored since is left out, as the rule would. A value out of range is 400 `invalid_request`; when the event's own settings are needed and admin cannot be read, 503 `admin_unavailable`.

## Settings
Per event, through the admin settings API (module `games`). Everything here is optional per event.

| Key | Type | Default | Meaning |
|---|---|---|---|
| `surges` | boolean | `true` | Detect surges at all |
| `surge_threshold` | integer, 2–500 | `4` | Players on one game that start a surge |
| `surge_rise` | string: `off`, `2` or `4` | `2` | Players a game must gain within 10 minutes to surge (additive, #1263; U4 B); `off` is the threshold alone |
| `surge_cooldown_minutes` | integer, 1–1440 | `15` | Minutes after a surge starts before that game can surge again |

## The organiser's page
Additive, #1266 (G6): the Games page, `/games/crew` (Caddy strips `/games`; the bare `/games` goes there), in the organiser shell, under "Run the event" in the Event menu, shown with any of `games.catalogue.moderate`, `games.ignore.write`, `games.notes.write` or `admin.settings.read`. Every action on it goes through this API as the person (or admin's settings API for the hot games settings), so each keeps its right, its audit entry and its events; the page writes nothing of its own. It finds games only on Discord's list: it takes no typed name. Every game in its lists and search results shows its [art](#art): the square icon, else the large picture cut to the square; a game with neither (a listed game not entered here) shows its first letter. Each row keeps its name and its line on one line each. A dialog that changes a game (Links and notes' store link, Merge) sends the revision the person saw, so a change made after it opened answers `version_conflict` on the dialog instead of being overwritten; any refusal comes back on its dialog in words. A Main games change is built on the list as read, and refused while it cannot be read.
- **Main games** (`games.catalogue.moderate`): added from a search of Discord's list, ordered by dragging (or Move up and Move down without a script), removed; each line says who plays it now (the last counted minute) and its hours here (the bot's player-time).
- **Most played here** (any of the three games rights): the event's active games, most player-time first, each with a menu of what the person's rights allow: Add to main games, Change art, Merge (`games.catalogue.moderate`), Links and notes (`games.notes.write`; the store link with `games.catalogue.moderate`), Ignore (`games.ignore.write`). While the bot's player-time does not answer, the list keeps the catalogue's order and says so.
- **Ignored** (`games.ignore.write`): each ignored game with who ignored it and when, Un-ignore, and Ignore a game from a search of Discord's list; an ignore is asked once more first.
- **Links and notes**: the store link, marked automatic while it comes from Discord's list (clearing the organiser's own brings it back); the wiki link from the pattern, Change (the crew's own address) or "No wiki page"; the Markdown note.
- **The Wiki panel** (read with the settings rights, saved with `admin.settings.write`): the main page, the example game page and its game, the pattern found or the advanced field when none is found, and the LAN line. While the setting cannot be read, the panel says so.
- **Hot games** (`/games/crew/hot`, the settings rights): the [Settings](#settings) below, read and saved through admin's settings API (`GET`/`PUT /api/admin/settings/games`, admin's own rights, version and audit) with a slider and chips, and [the preview](#the-preview) of the settings being tried (`games.catalogue.moderate`: with it but without `admin.settings.write`, the controls move for the preview and nothing is saved).

## Feature flags
`games.enabled` (Games at this event, default `true`; declared in [flags.yaml](flags.yaml), additive, #745). Off, the games API on the event's hostname answers 404 `not_found` ("not at this event") and no activity brings a game in; the catalogue stays as it is, and switching Games on again finds it so.

## Lifecycle
- **Clone with the series** (D6 A, [tenants.md](tenants.md#series-and-clone)): on `tenants.tenant.cloned`, an event with no entries yet gets the source's entries with their names, identifiers, Main games, the ignore list and merges, the organiser's store links, the notes, each game's wiki choice and the wiki setting (additive, #1264; the new event's art is copied again, onto its own files and quota), and a **snapshot of the source's order** (its games as `GET /api/games/catalogue` ordered them, player-time included), which orders the new event before anyone plays. It reads the source in the source's tenant context and writes the new one's; no read crosses events afterwards. Delivered at least once: a second delivery copies nothing.
- **The statistics' reset** (E8): see [The order](#the-order).
- **Archive and delete** (E9): an archived event's catalogue is read-only (409 `event_archived`) and no minute is counted; on `tenants.tenant.deleted` the event's entries, its version and snapshot, its art copies, its kept minutes and surges and its unsent events go. The module's only personal data is who ignored a game (additive, #1266: the user's id and the name they had then, for [the organiser's page](#the-organisers-page)); a clone does not copy it, `tenants.user.deleted` clears it in every event, and the event's personal retention (`tenants.retention.reached` with `data_class: personal`) clears it in that event, the ignore itself staying. Everything else is entries and counts; who changed what is in the tenants audit log.
- **Games down** (E2): the bot keeps its last copy of the list and the entries ([bot.md](bot.md#counts)); Tournament's picker answers as it does without a catalogue ([tournament.md](tournament.md)); surges wait.

## For the bot
Internal, with the service identity of the bot alone (and Screen's for the event's entries) (`/internal/games/…` is never routed by Caddy):
- `GET /internal/games/list?since_version=` → `{"version", "games": [{"id", "name", "aliases"}]}`: Discord's list as the bot matches against it; `{"version", "unchanged": true}` when `since_version` is the current version. Version 0: no list read yet.
- `GET /internal/games/catalogue?tenant_id=` → `{"catalogue_version", "games"}`: every entry of the event, each status, as `GET /api/games/catalogue/{game_id}` returns it, so the bot leaves ignored games out and counts merged ones where they went. Screen reads it too (additive, #1265), with its own service identity, for each game's art and status ([For the screens](#for-the-screens)).

## For the screens
Internal, with Screen's service identity (additive, #1265; [screen.md](screen.md#widgets), `hot_game`):
- `GET /internal/games/surges/live?tenant_id=` → `{"surges": [{"game", "started_at", "players", "from", "minutes"}]}`: each surge on now, the newest first, of an active game only (an ignored or merged game's surge is left out while it lasts). `game` is the whole game as `GET /api/games/catalogue/{game_id}` returns it, its art with each picture's width included; `players` its players in the newest counted minute (0 when that minute had none); `from` the rise's ground, `{"players", "at"}`: the fewest players of the counted minutes in the 10 minutes before `started_at` (a minute without the game counts 0), the latest such minute, or `null` when none was counted then (`surge_rise` off after a gap); `minutes` the counted minutes of the last 30 minutes up to the newest, oldest first, each `{"at", "players"}`. Counts only, as the surge events ([Surges](#surges)).

## Consumes
`bot.activities.counted` on the event's stream (a listed game an activity names enters, [The catalogue](#the-catalogue); its players count for [surges](#surges)); `admin.settings.changed` on the event's stream (the surge settings); `tenants.tenant.cloned` and `tenants.retention.reached` (additive, #1266: `personal` clears who ignored each game) on the event's stream; `tenants.tenant.deleted` and `tenants.user.deleted` (additive, #1266: the user is cleared as who ignored a game) on the platform stream.

## Rights
`games.catalogue.moderate` (edit, hide, merge, identifiers, cover art, Main games, see hidden games, the surge preview). `games.ignore.write` (additive, #1262: ignore and un-ignore, see ignored games; [Ignore](#ignore)). `games.notes.write` (additive, #1264: each game's note and wiki choice; event admins hold it through their role, and the crew presets `screen_crew`, `moments_crew` and `tournament_crew` carry it beside `games.ignore.write`; [Links and notes](#links-and-notes)).

## Events (version 1)
Envelope, naming and transport: [admin.md](admin.md#events). Listed in the catalog: [events.md](events.md).

| Type | When | Audience | `data` |
|---|---|---|---|
| `games.game.added` | A game of Discord's list entered the event's catalogue | event-wide, `public` | `game`, `catalogue_version`, `actor_user_id` (`null` when an activity brought it in) |
| `games.game.changed` | A game was edited, hidden or shown again, or renamed by the daily refresh | event-wide, `public` | `game` (absent when the game was hidden: then `game_id` and `status` instead), `changed` (field names), `catalogue_version`, `actor_user_id` (`null` for the refresh) |
| `games.game.merged` | A game was merged into another | event-wide, `public` | `game_id`, `into_game_id`, `catalogue_version`, `actor_user_id` |
| `games.game.ignored` | A game was ignored (additive, #1262) | event-wide, `public` | `game_id`, `catalogue_version`, `actor_user_id`; never the game |
| `games.game.unignored` | An ignored game was un-ignored (additive, #1262) | event-wide, `public` | `game`, `catalogue_version`, `actor_user_id` |
| `games.surge.started` | Players on one game reached the threshold and rose by `surge_rise` ([Surges](#surges)) | event-wide, `public` | `game` (`id`, `name`, `cover_url`: `null` while the game has none), `players`, `threshold` |
| `games.surge.ended` | A surge ended | event-wide, `public` | `game` (`id`, `name`), `players` |

`game` is the whole game as `GET /api/games/catalogue/{game_id}` returns it: never a note's text (`has_note` at most). `changed` may also name `cover_url`, `store_links`, `note` and `wiki` (additive, #1264). The audience of these events is `public` because the game is; consumers never show `actor_user_id` to people.

## Not in this contract
Each game's competition rules (they wait with mini tournaments until after version 1, [0031](../docs/decisions/0031-mini-tournaments-after-v1-day-schedules.md)), rosters, rounds and Play sessions (Tournament's, [0030](../docs/decisions/0030-finals-integrated-one-tourney-core.md)), LFG (in the backlog; the `game` topic in Notify already lists `games.lfg.opened` for when it exists), and how the bot reads presence (the bot contract).
