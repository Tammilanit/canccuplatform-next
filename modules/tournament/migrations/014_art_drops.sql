-- A session's game art copy is dropped after a commit too (#1431): a copy staged for a write that
-- never kept it, and a copy a committed write replaced or whose session it removed, go with the
-- upkeep's sweep (src/file-drops.ts, src/game-art.ts) instead of being deleted inline.
ALTER TABLE tournament_file_drops DROP CONSTRAINT tournament_file_drops_kind_check;
ALTER TABLE tournament_file_drops ADD CONSTRAINT tournament_file_drops_kind_check CHECK (kind IN ('photos', 'screens', 'art'));
