-- The art of a game the games catalogue lacks (D33, L6): found from its name or a pasted Steam
-- link, replaceable by the crew. Null for a catalogue game: the screens take that art from the catalogue.
ALTER TABLE tournament_sessions ADD COLUMN game_art_url text;
