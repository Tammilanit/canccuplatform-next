-- What the venue screen and the hub read of a session besides its run (#948): the latest lobby
-- roster (who is in, who is missing: presence data, names only, dropped when the session ends),
-- the players the bot found not in voice at Announce or Lock (their team and room, for the screen's
-- "not in voice" list), and the reveal as Score ready sent it (the screen holds it a few minutes).
ALTER TABLE tournament_sessions
  ADD COLUMN lobby_roster jsonb,
  ADD COLUMN not_in_voice jsonb NOT NULL DEFAULT '[]',
  ADD COLUMN reveal jsonb;
