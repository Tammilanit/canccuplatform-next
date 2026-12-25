-- A score screen matches never took (#1586): the upkeep drops its file but keeps the row as
-- `failed` (bytes 0), for its uploader's next page to say "Not sent, send it again"; `told_at` is
-- when that page said it, so it is said once (src/file-drops.ts, src/screen-register.ts).
ALTER TABLE tournament_screens DROP CONSTRAINT tournament_screens_state_check;
ALTER TABLE tournament_screens ADD CONSTRAINT tournament_screens_state_check CHECK (state IN ('registering', 'draft', 'saved', 'discarded', 'failed'));
ALTER TABLE tournament_screens ADD COLUMN told_at timestamptz;
