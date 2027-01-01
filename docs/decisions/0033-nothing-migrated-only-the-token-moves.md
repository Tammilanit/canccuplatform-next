# 0033. Nothing is migrated; only the bot token moves

- **Status:** Accepted (supersedes [0004](0004-nothing-migrated.md); amends the legacy-bot consequence of [0013](0013-multi-tenant-core.md); point 2 superseded by [0037](0037-finals-one-app-news-only.md): no token moves)
- **Date:** 2026-12-09

## Context
[0004](0004-nothing-migrated.md) started the platform empty with one exception: at the switch the legacy bot's data moved into its event. Step 6 built that import (#125): `python -m lanstage_bot import-legacy` read the legacy `.env` and data directory and moved the token, two channels, two settings and the finals state, the last two into a table of their own (`bot_legacy`) for the Finals module to take later. History from the old platform was to follow (#389).

On 2026-12-09 the product owner decided that the platform starts from scratch: no legacy data is migrated, the legacy bot's included. Finals keeps its own data ([0030](0030-finals-integrated-one-tourney-core.md)), the event admin picks the channels in setup in a minute, and the import was code, a table and a contract row kept for one run. #389 (the history import) is closed for the same reason.

## Decision
1. **Nothing is migrated.** The new platform starts empty: no tournament, pizza, screen or bot data from the old system. Old repos and databases are kept as they are, never destroyed and not maintained.
2. **Only the bot token moves.** At the switch the legacy bot is stopped, and its token is entered once as the event's own application on the Discord page; the admin binds the server and picks the purposes as for any event. Nothing else moves.
3. **The one-token rule stays.** The platform and a legacy bot never run on one token at once ([0013](0013-multi-tenant-core.md) item 14): the Discord page refuses a new own application's token while another bot still holds a gateway session on it ([contracts/bot.md](../../contracts/bot.md), The client pool).

## Consequences
- The import goes: its command, its code and tests, the `bot_legacy` table (a destructive migration, empty on every host) and its row in contracts/bot.md.
- The switch is a runbook, not a run (`modules/bot/README.md`, The switch): stop the legacy bot, enter its token, bind the server, pick the purposes. Its trigger is unchanged: the Finals track's `/finals` live on the new bot.
- [0013](0013-multi-tenant-core.md)'s consequence that a legacy bot's data is migrated into its event's tenant no longer holds; the rest of it (the legacy bot stopped, its token in the tenant, the old container kept stopped as rollback) does.
- Old data stays readable in the old stores if anyone needs it.
