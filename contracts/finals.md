# Finals contract

Finals is the mini tourney, an outside app each event connects ([0030](../docs/decisions/0030-finals-integrated-one-tourney-core.md)): the app stays as it is, hosted where the host chooses, and the platform is its caller, never a provider. **The app is the one provider.** The bot module holds the event's connection and is the platform's one caller of the app (D19 A of [the Finals brief](../docs/briefs/track-finals.md)): it reads the app, tells the platform's news once as `bot.finals.*` events, and serves one internal read for the screens and Moments. The bot's side (the paths, the rights, the tab, the settings) is [bot.md](bot.md#finals).

This file holds what the platform uses of the app (its provider API for `/finals` and the two season reads), what the bot makes of them, and the demo's feed. The shapes here are the app's; a change on either side is passed to the other before it ships.

## The connection
Per event, in the bot ([bot.md](bot.md#finals)): the app's **address** (an https origin, `https://finals.example.org`), an optional **public address** people open (the same by default), and its **key**: the app's `PROVIDER_TOKEN`, sent as `Authorization: Bearer <key>` on every call, held sealed as the bot's provider secret `finals`, never shown, logged or emitted.
- **Test before every save:** the key opens `GET {address}/api/provider/status` and `GET {address}/api/seasons` answers the app's shape, else nothing is saved (`finals_test_failed`, with the failed step: `resolve`, `connect`, `auth` for a refused key, `answer` for an answer that is not the app's).
- **The address guard**, the event storage target's ([tenants.md](tenants.md#event-storage)): https on port 443, every address the name resolves to public, none of the platform's own hostnames; checked at every call, the request sent to the checked address with the name kept for TLS and `Host`; no redirect followed, and no connection kept from one call to the next.
- **A new address needs the key typed again,** so the stored key never goes to an address it was not tested with.
- **Off:** no connection, or the flag `finals.enabled` off ([flags.yaml](flags.yaml); on by default), or the bot off or the event archived: Finals is off everywhere: the app is not read and the internal read answers `null`.
- **`/finals`** calls the provider API below only while the Finals tab's `/finals` switch is on as well ([bot.md](bot.md#finals), additive #1722): off by default, since one bot at a time answers it in a server. Its calls go through the same address guard, each bounded as a whole like a read.

## The reads
Both with the bearer (the app lets it through its read gate). The app's times are UTC without a zone (`2026-12-29 10:17:48`); the platform reads them as UTC and gives them on as ISO 8601 with `Z`. Ids are the app's integers; the platform gives them on as strings.
- `GET {address}/api/seasons`: every season, newest first: `id`, `name`, `state` (`register`, `active`, `finished`, `cancelled`), `format`, `created_at`, `team_count`, `mode`. The bot reads the newest season that is `register` or `active`, else the newest one; a season it saw open last time is read once more while the app lists it, so its end is seen.
- `GET {address}/api/seasons/{id}`: `season` (`id`, `name`, `state`, `format`, `mode`, `created_at`, `started_at`, `finished_at`, …), `teams` (`id`, `name`, `players`), `matches` (`id`, `round`, `slot`, `format`, `status`, `teams`, `result`: the placed teams best first or `null`, `reportedBy`, `lobbyId`, `disputed`), `rounds` (by number: `name`, `format`, `advance`), `capacity` (teams), `champion` (a team id or `null`), `individuals` (`count` during sign-up; `leftOut` names). The platform keeps only what the hall may see (The internal read). Additive (#1729): a match's `disputed` (two teams reported different results) is read only for the crew's message ([bot.md](bot.md#finals-posts)) and kept beside the view, never in it; `leftOut` only as a count, once the season has started.
- Additive (#1733), new in the app at the same time: `GET {address}/api/provider/seasons/{id}/players` → `{"players": [{"discord_user_id": "…" or null, "name": "…", "team_id": "12" or null}]}`, every individual sign-up of the season, for the personal match messages only ([bot.md](bot.md#finals-match-messages)). An app that answers 404 there does not have it yet: no messages, no error. Asked only while the `/finals` switch is on and a match is ready, and again only when the ready matches or their teams' players change, or once when a match message held since the last read goes; its Discord ids are kept only as the told keys, never in the view, the events for the whole event, the internal read or a log line.

## The reader
In the bot: each connected event is read every 30 s while its season is `register` or `active`, every 5 minutes otherwise; one reader per event across restarts and copies of the container (the next read is a row each container claims in one statement).
- **What it keeps:** the public view below, and per match a digest of its result, its reports and its lobby code keyed with the connection's key, never the code. Additive (#1729): with each told result its round and its result (A corrected result), and, for the crew's messages, the matches with two different reports and when sign-up was last full. Additive (#1733): for the match messages, whether the app answers the players read and a digest of the ready matches it was asked for, and one row per person and match told (its Discord id, never its team). A new key at the same address drops the digests: the first read after it counts nothing as activity.
- **`last_activity_at`:** when the reader last saw a result, a team's report or a lobby code appear or change. The app gives no time for a match, so this is the only sign: a season is **being played** while it is `active`, has a live round, and its last activity is within an hour.
- **The app down or answering nonsense:** a read that takes over 20 s as a whole, or an answer over 1 MiB, counts as the app not answering (in a save's test, `connect` and `answer` `unreachable`). The last state stays, `failing_since` says since when; after 10 minutes the internal read answers `null` and Finals leaves the screens quietly. The Discord page's Finals tab says since when it does not answer.

## Events
Each piece of news is told once, also across a restart or a second container: its key is written in the transaction that adds its event to the outbox. The first read of a newly connected app tells nothing old; champions only count as news then within `finals_champions_minutes` of their `finished_at`. On the event's stream `t:<tenant>:events:bot` (emitter `bot`, [bot.md](bot.md#events-version-1), [events.md](events.md#bot)), version 1, event-wide and `public`, in the order a season goes:

| Type | When |
|---|---|
| `bot.finals.signup_opened` | A season is open for sign-up |
| `bot.finals.teams_drawn` | Its teams are drawn: it started |
| `bot.finals.round_started` | A round's first match exists |
| `bot.finals.match_decided` | A match, or a game of a series, has its result |
| `bot.finals.final_known` | The final's two teams are known |
| `bot.finals.champions` | The champions are known |
| `bot.finals.cancelled` | The season was cancelled |
| `bot.finals.result_undone` | A result told as decided was undone (additive, #1729; A corrected result) |

**Late news** (additive, #1723): the news of the first good read after the app did not answer for 30 minutes or more (since `failing_since`) carries `late: true` in its `data`; other news has no `late`. It is told as ever, and the bot posts it in Discord as ever, but Moments starts no Finals card for it (the hall hears no old result as new, [moments.md](moments.md#built-in-rules)). `result_undone` and `cancelled` never carry it.

Their `data` is built from the public view only; never a lobby code, a Discord id, the left-out names during sign-up or a link. Notify's `finals` topic takes `signup_opened` and `champions` ([notify.md](notify.md#topics-and-sources)), and the bot posts the news in the event's Discord ([bot.md](bot.md#finals-posts)). A player's own message that their match is ready is no news: it is `bot.finals.match_ready`, personal, for one player with an account here ([bot.md](bot.md#finals-match-messages), additive #1733).

## A corrected result
Additive (#1729). The app is getting an undo of its latest result (the Finals repo): the match is `pending` again, the round made from it is gone, and a finished season is `active` again. The reader knows a result only from what it told, so:
- **Undone:** a match it told as decided that is open again, or decided with another result (the undo and the new result seen in one read). It tells `bot.finals.result_undone` once per such match, with `season`, `round` and `match` (`{id`, `slot`, `game`, `teams}`, without its result), before the news of the same read.
- **Forgotten, so told again as new:** the told keys of that match, of every later round and its matches, of the final's teams when the undone match was before the final (a final's own game changes nothing of who plays it), and of the champions. A told match that is gone from the app was in a round the app made again: from its round on, the same is forgotten, with no `result_undone` (which match was undone is not known then).
- The corrected result, the round made again and the champions are then told as new; the channel's champions post is edited, not posted twice ([bot.md](bot.md#finals-posts)). A cancelled season's matches are gone with it: that is no undo.

## The internal read
`GET /internal/bot/finals?tenant_id=` (the bot's service paths, for `screen` and `moments`; [bot/finals.openapi.yaml](bot/finals.openapi.yaml)) → `{"finals": … | null}`: the **season** (with `capacity` in players for an individual season and `signed_up`), the **teams** with their players (none during an individual season's sign-up), the **rounds** with their matches, each match's **targets**, the **live round** (the first round with an open match), additively (#1729) **left out** (how many who signed up did not fit in the drawn teams, a count once the season has started, else `null`), additively (#1731) each open match's **live** (at least two of its teams have at least two people each in their voice rooms, counted from the bot's voice state: [bot.md](bot.md#finals-voice); `false` without rooms), **being played**, the **champions**, the **places**, `last_activity_at`, `checked_at`, `answering` and the Finals settings' times (`screens`). It never holds `lobbyId`, a Discord id, `leftOut` names during sign-up or a link.

**Targets** say where a match's teams go next: `{"place": 1, "round": 3, "slot": 1}`; `place` `"rest"` is everyone the match does not place, and `slot` `null` a match drawn at random from a pool (the app reshuffles there). A series (the final, `four`'s second round, `threeqc`'s first) is one slot: its games share slot 1, `game` is their number. **Places** come once the champions are known: 1 the champions, 2 the other finalist, 3 the format's third tier (the semifinal's other teams; in `four` a team that won a game of the second round, in `fourqc` the second round's teams; none in `three` and `threeqc`).

The app's eight formats, as the bot reads them:

| Format | Teams | Rounds |
|---|---|---|
| `three` | 3 | Quick Cash (winner to the final, the rest to round 2) · HEAD2HEAD · Final |
| `threeqc` | 3 | Quick Cash Series (all three, points; the top two to the final) · Final |
| `four` | 4 | Cashout (winner to the final, the rest to round 2) · Quick Cash Series (first to two wins) · Final |
| `fourqc` | 4 | Cashout · one Quick Cash · Final |
| `six` | 6 | Opening Quick Cash ×2 · Losers Cashout · Semifinal · Final |
| `eight` | 8 | Round 1 ×2 (the rest pooled into round 2) · Round 2 ×2 · Semifinal · Final |
| `nine` | 9 | Quick Cash ×3 · Second Chance Quick Cash · Cashout ×2 (pooled) · Semifinal · Final |
| `twelve` | 12 | Round 1 ×3 · Quick Cash ×2 (pooled) · Round 3 ×2 (pooled) · Second Chance · Semifinal · Final |

The final is best of three in every format. An unknown format is shown as plain rounds: the app's rounds and matches, no targets, and only the champions' places; never an error.

## The demo feed
`events/demo/finals-feed.json` (O7): what a mini tourney answers at five stages of one made-up season (sign-up open, drawn, playing, the final, champions), with its own key. On a dev version whose bot names it (`LANSTAGE_BOT_FINALS_FEED`, as CI's stacks do) it answers for `https://finals.demo.test` in place of an app, its stages turning every `stage_minutes` by the clock. It answers the two reads and the provider's status only: `/finals` on a demo stack says to try again later.

## The provider API
The app's provider API, under `{address}/api/provider`, for the bot's `/finals` ([bot.md](bot.md#commands), #1722). JSON over HTTPS; every request carries the bearer; missing or wrong → `401` `unauthorized`.

### Conventions
- JSON in and out, field names in `snake_case`.
- Ids (season, entry, team) are opaque strings. Consumers compare them and pass them back; they never parse them or do arithmetic on them.
- Times are ISO 8601 UTC strings (`2026-11-07T18:00:00Z`).
- A player's team is read at query time (an admin can swap players between teams after the start). Consumers must not cache it.
- Errors use the common body, with the HTTP status in the table:

```json
{"error": {"code": "registration_closed", "message": "Registration is closed for this season."}}
```

| Code | HTTP | When |
|---|---|---|
| `no_season` | 404 | No season with that id. (`GET {base}/status` with no season is not an error; it returns `{"season": null}`.) |
| `registration_closed` | 409 | The season is not in `register`, or is in team mode (sign-up by Discord is individual only), or every place is taken, reserves included (36 players, the largest format's). |
| `name_taken` | 409 | Another entry in the season already uses that name, including names taken by page sign-ups. The bot's `/finals` opens its name form. |
| `not_registered` | 404 | The Discord user has no entry in the season. |
| `rate_limited` | 429 | Too many requests. Consumers may retry later. |
| `unauthorized` | 401 | The bearer is missing or wrong. |
| `invalid_request` | 400 | The body misses a required field or a field fails validation (e.g. the name breaks the nick rules). |

`message` is for logs and may change; consumers branch on `code`. Below, `{base}` is `{address}/api/provider`.

### `GET {base}/status`
The current season, or none. Always `200`.

```json
{"season": null}
```

```json
{
  "season": {
    "id": "7",
    "name": "Friday finals",
    "state": "register",
    "mode": "individual",
    "format": "nine",
    "registered": 5,
    "capacity": 27,
    "champion": null
  }
}
```

| Field | Type | Meaning |
|---|---|---|
| `season` | object or `null` | The newest season not yet finished; if none, the newest finished one; `null` if there is no season at all. |
| `id` | string | Opaque season id; use it in the entries paths. |
| `name` | string | Season name. |
| `state` | `"register" \| "active" \| "finished"` | The season's phase. |
| `mode` | `"teams" \| "individual"` | Registration mode. |
| `format` | string | Bracket format. |
| `registered` | integer | Players signed up (individual mode) or teams registered (team mode). In individual mode it may pass `capacity`: sign-up stays open, and those over it are reserves, up to 36 players. |
| `capacity` | integer | In individual mode, players (the format's teams × 3, e.g. `nine` → 27); in team mode, teams. |
| `champion` | object or `null` | When `state` is `finished`: `{"name": "<team name>", "players": ["…", "…", "…"]}`; else `null`. |

### `POST {base}/seasons/{id}/entries`
Signs a Discord user up as an individual.

```json
{"discord_user_id": "123456789012345678", "name": "Player One"}
```

| Field | Type | Meaning |
|---|---|---|
| `discord_user_id` | string | Discord snowflake, as a string. |
| `name` | string | Display name in the tourney; the bot sends the server nickname sanitised to the nick rules. |

Response `{"id": "<entry id>", "created": true}`: `201` when a new entry was made, `200` with `"created": false` when this user already had one (idempotent per user: the name in the request is ignored then). One entry per (season, `discord_user_id`), also across page sign-ups. The provider keeps any edit token server-side; it never appears in a response.

Errors: `no_season`, `registration_closed`, `name_taken`, `invalid_request`.

### `GET {base}/seasons/{id}/entries/by-discord/{discord_user_id}`
The user's entry. `200`:

```json
{"id": "41", "name": "Player One", "team_id": null}
```

`team_id` is an opaque team id once teams are formed, else `null`; read at query time.

Errors: `no_season`, `not_registered`.

### `DELETE {base}/seasons/{id}/entries/by-discord/{discord_user_id}`
Withdraws the user while the season is in `register`. `204`, no body.

Errors: `no_season`, `not_registered`, `registration_closed` (the season has started).

### `POST {base}/links`
A page link for the caller. The bot shows it ephemerally (only the caller sees it). The platform's hub becomes a second caller (0030, point 2; not built yet): it will ask the bot for the link, and the returned URL is checked against the connection's public address.

```json
{"discord_user_id": "123456789012345678", "discord_username": "playerone", "role_ids": ["111", "222"]}
```

| Field | Type | Meaning |
|---|---|---|
| `discord_user_id` | string | Discord snowflake. |
| `discord_username` | string | Discord username, for display. |
| `role_ids` | array of strings, optional | The caller's role ids in the server. The app grants admin when one is in its own allowlist. |

Response `200`:

```json
{"url": "https://<app host>/#d=<token>", "expires_at": "2026-11-07T18:15:00Z"}
```

| Field | Type | Meaning |
|---|---|---|
| `url` | string | Open as is. A short-lived link token sits in the fragment; the token format is the app's own and not part of this contract. |
| `expires_at` | string | When the link stops working (about 15 min); reusable until then. |

Errors: `invalid_request`.

## Additive rule
New fields and endpoints may appear; consumers ignore unknown fields. Fields and codes here are not removed or renamed without a change here first, passed to the app's author before it ships.
