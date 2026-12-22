-- A moderator changed the game's Steam id (#1414): its cover came from the old art order, so the
-- sweep looks for the large picture again and a new copy replaces it. The organiser's own cover
-- is never replaced.
ALTER TABLE games_entries ADD COLUMN art_cover_stale boolean NOT NULL DEFAULT false;
