-- The tournament's window on the screens (#1089): the session's optional planned heat length, for
-- "ends ≈" on the live screen, and a short "how to join" line for the match called. Additive; a
-- clone copies them.
ALTER TABLE tournament_sessions ADD COLUMN heat_minutes integer;
ALTER TABLE tournament_sessions ADD COLUMN how_to_join text;
