# games

The games module serves [contracts/games.md](../../contracts/games.md): the event's game catalogue, which is Discord's list of detectable applications and nothing else, its Main games, the ignore list and the order the hub, Tournament's picker and the organiser read, and surges (#1262, #1263, the [Games track plan](../../docs/briefs/track-games.md#plan), G2 and G3).

## How it works

- **Discord's list** (`list.ts`, `refresh.ts`): one global table, `games_list`, refreshed at start and then daily from `https://discord.com/api/v10/applications/detectable` (D3 A). A refresh replaces the list in one transaction and bumps its version only when it changed; a failed or empty answer leaves the last good list and tries again in an hour. A changed list renames each event's entries (E6 A: an organiser's own name wins). The demo stack reads `events/demo/games-list.json` instead (`CANCCU_GAMES_LIST_FILE`, O5).
- **Entries** (`store.ts`, `consumer.ts`): a listed game enters the event when the bot's `bot.activities.counted` first names it, or when it is made a Main game or ignored. Its id is `g_<Discord application id>`, the same at every event and before anyone plays it. Nothing else enters; at most 5,000 entries per event (O3).
- **The order** (`order.ts`, `catalogue.ts`): Main games in their order, then player-time from the bot's `GET /internal/bot/games/played`, then followers from Notify's `GET /internal/notify/follows/counts`, then the clone's snapshot of the previous event's order, then the name. A read that does not answer is left out (E2). The ordered list and each search page are cached in Valkey per `catalogue_version` for a minute (O4).
- **Changes** (`moderation.ts`, `routes.ts`): Main games, Ignore and un-ignore (`games.ignore.write`, also held through the crew presets), edit and merge (`games.catalogue.moderate`). Each runs in one transaction with its audit entry and its outbox events.
- **Surges** (`surge-rule.ts`, `surges.ts`, `preview.ts`; #1263, G4): each `bot.activities.counted` minute's players per active game are kept for 48 hours (`games_minutes`) and run once through the rising rule (U4 B): at least `surge_threshold` players and up by `surge_rise` within 10 minutes, then the cool-down; two counted minutes below end it. The settings come from admin (`games` module settings). `GET /api/games/surges/preview` replays the last 24 hours under given settings (O2).
- **The `game` topic** (`topic.ts`): registered with Notify at start, so a game's followers hear "<game> is hot"; it expires when the surge ends or after 30 minutes.
- **The bot's reads** (`routes-internal.ts`): the list by version, and the event's entries with their status.
- **Lifecycle** (`consumer.ts`): clone copies entries, Main games, the ignore list, merges and a snapshot of the order (D6 A); a deleted event's rows go (E9); an archived event is read-only (409 `event_archived`); `games.enabled` off answers 404 and takes no new entries.

## Check

```sh
npm ci && npm run lint && npm run typecheck && npm test
```

Run `npm ci` in `packages/kit-ts` first (`scripts/check-module games` does it all). The tests need Postgres: `CANCCU_DATABASE_URL` naming a database whose name ends in `_test`; without it they are skipped.

## Environment

`CANCCU_DATABASE_URL`, `CANCCU_MIGRATE_DATABASE_URL` (the migration role), `CANCCU_TENANTS_URL`, plus the kit's `CANCCU_MODULE`, `CANCCU_VERSION`, `CANCCU_VALKEY_URL`, `CANCCU_ADMIN_URL`, `CANCCU_SERVICE_KEY`. Optional: `CANCCU_BOT_URL` and `CANCCU_NOTIFY_URL` (default the stack's), `CANCCU_GAMES_LIST_FILE` (a stand-in for Discord's list), `CANCCU_SIGNIN_HOSTNAME`, `CANCCU_SUPERADMIN_HOSTNAME`, `CANCCU_IP_MODE=demo` (only with version `dev`).

Through Caddy: `/api/games/health` and the contract's `/api/games/…` paths. `/internal/games/…` is reached only on the stack's network.
