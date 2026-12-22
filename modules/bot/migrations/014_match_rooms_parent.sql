-- Additive (#1469): the category a pending match room was asked for. The retry and the backstop
-- look for an unstored room there, not in the `match_voice` category picked now, so a re-pick or
-- a clear meanwhile neither loses the room nor makes a second one. Null on rows pending before:
-- those are looked for in the category picked now, as before.
ALTER TABLE bot_match_rooms ADD COLUMN IF NOT EXISTS parent_id text;
