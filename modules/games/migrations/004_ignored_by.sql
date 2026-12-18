-- Who ignored a game, for the organiser's Ignored list (#1266): the user id, and the name it had
-- then, so the page needs no read of another module per row. Personal data: a user's deletion and
-- the event's personal retention clear both (consumer.ts); a clone does not copy them.
ALTER TABLE games_entries
  ADD COLUMN ignored_by text,
  ADD COLUMN ignored_by_name text;
