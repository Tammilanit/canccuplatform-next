-- When the wiki check last took this game (#1414): a run asks at most its page cap, the games
-- checked longest ago first, so an event with more games than the cap has them all checked in turn.
ALTER TABLE games_entries ADD COLUMN wiki_asked_at timestamptz;
