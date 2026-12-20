-- Additive (step 7, #129: the bot's tournament side; contracts/bot.md, Match voice).
--
-- The voice rooms the bot made in the `match_voice` category for a run of the matches module
-- (contracts/matches.md, The Discord work): one per run and room key (`lobby`, `team:<id>`), so
-- a move whose `channel_id` is still null finds the room made for its key, a request sent again
-- makes no second room, and the backstop removes a run's rooms that nobody released
-- (`made_at`: about T+3 h, since the lobby opens at about T−15). Discord ids and the room's
-- name only, never who is in it. The rows belong to the binding: an unbind and a deleted event
-- delete them.
CREATE TABLE IF NOT EXISTS bot_match_rooms (
  tenant_id text NOT NULL DEFAULT NULLIF(current_setting('lanstage.tenant', true), ''),
  run_id text NOT NULL,
  room_key text NOT NULL,
  channel_id text NOT NULL,
  name text NOT NULL,
  team_id text,
  made_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, run_id, room_key)
);
ALTER TABLE bot_match_rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE bot_match_rooms FORCE ROW LEVEL SECURITY;
CREATE POLICY lanstage_tenant ON bot_match_rooms
  USING (tenant_id = NULLIF(current_setting('lanstage.tenant', true), ''))
  WITH CHECK (tenant_id = NULLIF(current_setting('lanstage.tenant', true), ''));

GRANT SELECT, INSERT, UPDATE, DELETE ON bot_match_rooms TO lanstage_bot_app;
