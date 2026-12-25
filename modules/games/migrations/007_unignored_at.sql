-- When the crew last un-ignored the game (#1590): the minutes before it were counted without the
-- game, so the surge rule leaves them out of its rise instead of reading them as 0 players.
ALTER TABLE games_entries ADD COLUMN unignored_at timestamptz;
