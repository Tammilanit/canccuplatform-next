-- Additive (#1722): `/finals` switched on for the event, on its Finals connection. Off by
-- default: one bot at a time answers `/finals` in a server, and the legacy bot answers until the
-- crew switches (modules/bot/README.md, The switch). The switch goes with the connection.
ALTER TABLE bot_finals_connections ADD COLUMN IF NOT EXISTS command boolean NOT NULL DEFAULT false;
