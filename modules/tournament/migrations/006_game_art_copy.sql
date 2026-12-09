-- The session's game art kept on the event's own files (#1039): screens read a cover only from the
-- event's hostname, so art found on Steam or pasted as a link is copied under
-- `<tenant>/tournament/art/<game_art_file>` and `game_art_url` names the copy. `game_art_bytes` is
-- what the copy counts on the event's quota; `game_art_source` the link it came from, which a clone
-- copies again for the new event. A copy belongs to one session and goes with it.
ALTER TABLE tournament_sessions
  ADD COLUMN game_art_file text,
  ADD COLUMN game_art_bytes integer NOT NULL DEFAULT 0,
  ADD COLUMN game_art_source text;
CREATE UNIQUE INDEX IF NOT EXISTS tournament_sessions_art_file
  ON tournament_sessions (tenant_id, game_art_file) WHERE game_art_file IS NOT NULL;
