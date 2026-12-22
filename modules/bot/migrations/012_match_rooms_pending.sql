-- Additive (#1431, the #1274 pattern): a match room is recorded before Discord is asked to make
-- it, its `channel_id` null while it is pending, and set when the room is stored. A retry of the
-- request then finds a room an earlier try made but never stored, instead of making a second one
-- for the run and key, and the backstop removes one whose retry never came (src/lanstage_bot/
-- match_rooms.py). Nothing deletes a made room inline any more.
ALTER TABLE bot_match_rooms ALTER COLUMN channel_id DROP NOT NULL;
