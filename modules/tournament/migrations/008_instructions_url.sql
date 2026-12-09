-- The session's optional instructions page (D23 A, #1065): an https link the set-up form sets and
-- the player's and crew's pages show as "How to play". Additive; a clone copies it.
ALTER TABLE tournament_sessions ADD COLUMN instructions_url text;
