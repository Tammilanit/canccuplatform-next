-- Additive (#1417): the platform guild's `/platform` command write still owed to Discord
-- (contracts/bot.md, The platform guild). The binding commits with its row here; the write is
-- tried at once and then again by a sweep until Discord takes it (AGENTS.md: a write that spans
-- two places). `wanted` false: the command must go (a guild left by a move or a DELETE). Global,
-- as the binding is: on scripts/tenancy-global-tables.txt.

CREATE TABLE IF NOT EXISTS bot_platform_commands (
  guild_id text PRIMARY KEY,
  wanted boolean NOT NULL,
  since timestamptz NOT NULL
);

GRANT SELECT, INSERT, UPDATE, DELETE ON bot_platform_commands TO lanstage_bot_app;
