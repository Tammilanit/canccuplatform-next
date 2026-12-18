# games

The games module serves [contracts/games.md](../../contracts/games.md): the event's game catalogue, which is Discord's list of detectable applications and nothing else, its Main games, the ignore list and the order the hub, Tournament's picker and the organiser read, and surges (#1262, #1263, the [Games track plan](../../docs/briefs/track-games.md#plan), G2 and G3).

## How it works

- **Discord's list** (`list.ts`, `refresh.ts`): one global table, `games_list`, refreshed at start and then daily from `https://discord.com/api/v10/applications/detectable` (D3 A). A refresh replaces the list in one transaction and bumps its version only when it changed; a failed or empty answer leaves the last good list and tries again in an hour. A changed list renames each event's entries (E6 A: an organiser's own name wins). The demo stack reads `events/demo/games-list.json` instead (`CANCCU_GAMES_LIST_FILE`, O5).
- **Entries** (`store.ts`, `consumer.ts`): a listed game enters the event when the bot's `bot.activities.counted` first names it, or when it is made a Main game or ignored. Its id is `g_<Discord application id>`, the same at every event and before anyone plays it. Nothing else enters; at most 5,000 entries per event (O3).
- **The order** (`order.ts`, `catalogue.ts`): Main games in their order, then player-time from the bot's `GET /internal/bot/games/played`, then followers from Notify's `GET /internal/notify/follows/counts`, then the clone's snapshot of the previous event's order, then the name. A read that does not answer is left out (E2). The ordered list and each search page are cached in Valkey per `catalogue_version` for a minute (O4).
- **Changes** (`moderation.ts`, `routes.ts`): Main games, Ignore and un-ignore (`games.ignore.write`, also held through the crew presets), edit and merge (`games.catalogue.moderate`). Each runs in one transaction with its audit entry and its outbox events.
- **Art** (`art.ts`, kit-ts `@canccu/kit/art`): the art order (Discord's icon for lists; Steam's `library_hero`, then its capsule, then Discord's cover for heroes and cards), copied once per entry to `/files/<tenant>/games/art/`, re-encoded, on the event's quota, served at `/api/games/art/<file>` with each picture's own size. A sweep every minute copies what entries still want and removes copies that were replaced or that a failure left behind (the row is committed with its bytes reserved before the file is written). `PUT …/cover` replaces a game's large picture.
- **Links and notes** (`stores.ts`, `routes-links.ts`): store links from the list's skus (Steam, Xbox, Google Play; the organiser's own replace them), and a Markdown note per game (`games.notes.write`) read only by signed-in members through its own route, never in a `Game` or an event.
- **The wiki link** (`wiki.ts`, `wiki-check.ts`): the event's wiki setting under the settings rights, the pattern found from an example page, each game's link and the crew's choice, and the daily check of each generated link through kit-ts `checkOutbound` (public addresses only, unless a superadmin approved the LAN hostname), one page a second, no redirect followed, the status only.
- **Surges** (`surge-rule.ts`, `surges.ts`, `preview.ts`; #1263, G4): each `bot.activities.counted` minute's players per active game are kept for 48 hours (`games_minutes`) and run once through the rising rule (U4 B): at least `surge_threshold` players and up by `surge_rise` within 10 minutes, then the cool-down; two counted minutes below end it. The settings come from admin (`games` module settings). `GET /api/games/surges/preview` replays the last 24 hours under given settings (O2).
- **The `game` topic** (`topic.ts`): registered with Notify at start, so a game's followers hear "<game> is hot"; it expires when the surge ends or after 30 minutes.
- **The organiser's Games page** (`src/pages/`, `static/`; #1266, G6, [contracts/games.md](../../contracts/games.md#the-organisers-page)): `/games/crew` in the organiser shell (packages/ui), with Main games, Most played here, Ignored and the Wiki panel (`crew.ts`, `views.ts`, `wiki-panel.ts`), a game's Links and notes, Change art and Merge as pages of their own (`game.ts`, `game-views.ts`), and the Hot games tab (`hot.ts`, `hot-views.ts`) with admin's settings and the 24-hour preview. Every action is a plain form sent on to the API as the person (`kit.ts`, `viaApi`), or to admin's settings API for the hot games settings; `static/games.js` only adds drag to order and the preview on change. Each part shows only to whoever holds its right. Who ignored a game (`ignored_by`, its name then) is the module's one piece of personal data: a user's deletion and the event's personal retention clear it.
- **The bot's and Screen's reads** (`routes-internal.ts`, `surges-live.ts`): the list by version, the event's entries with their status and art (the bot and Screen), and for Screen's hot game the surges on now with their players, the rise's ground and the last 30 counted minutes (#1265).
- **Lifecycle** (`consumer.ts`): clone copies entries, Main games, the ignore list, merges, store links, notes, wiki choices, the wiki setting and a snapshot of the order (D6 A), and the new event copies its art again; a deleted event's rows and art go (E9); an archived event is read-only (409 `event_archived`); `games.enabled` off answers 404 and takes no new entries.

## Check

```sh
npm ci && npm run lint && npm run typecheck && npm test
```

Run `npm ci` in `packages/kit-ts` and `packages/ui` first (`scripts/check-module games` does it all). The tests need Postgres: `CANCCU_DATABASE_URL` naming a database whose name ends in `_test`; without it they are skipped.

## Environment

`CANCCU_DATABASE_URL`, `CANCCU_MIGRATE_DATABASE_URL` (the migration role), `CANCCU_TENANTS_URL`, plus the kit's `CANCCU_MODULE`, `CANCCU_VERSION`, `CANCCU_VALKEY_URL`, `CANCCU_ADMIN_URL`, `CANCCU_SERVICE_KEY`. The shared files volume at `/files` (art copies). Optional: `CANCCU_BOT_URL` and `CANCCU_NOTIFY_URL` (default the stack's), `CANCCU_GAMES_LIST_FILE` (a stand-in for Discord's list), `CANCCU_SIGNIN_HOSTNAME`, `CANCCU_SUPERADMIN_HOSTNAME`, `CANCCU_IP_MODE=demo` (only with version `dev`).

Through Caddy: `/api/games/health`, the contract's `/api/games/…` paths and the Games page under `/games/` (prefix stripped). `/internal/games/…` is reached only on the stack's network.
