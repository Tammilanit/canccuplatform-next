-- A remembered in-game name's key comes from the code's `nameKey` alone (#1275): SQL's lower()
-- keeps non-ASCII capitals under the C collation, so the index and the code disagreed on which
-- names are one. The code writes `name_key` and every read matches on it.
--
-- The rows already kept (dev rows only, no legacy data) first get a key no name ever has, unique
-- per row; then, per event, their name as it stands, which the old index kept unique already. A
-- name with capitals is matched again once it is linked anew. The tenant is set per event because
-- row-level security binds the migration role too.
ALTER TABLE tournament_game_names ADD COLUMN name_key text NOT NULL DEFAULT ('legacy:' || gen_random_uuid());
DO $$
DECLARE t text;
BEGIN
  FOR t IN SELECT tenant_id FROM tournament_tenants LOOP
    PERFORM set_config('lanstage.tenant', t, true);
    UPDATE tournament_game_names SET name_key = name;
  END LOOP;
  PERFORM set_config('lanstage.tenant', '', true);
END $$;
ALTER TABLE tournament_game_names ALTER COLUMN name_key DROP DEFAULT;
DROP INDEX tournament_game_names_name;
CREATE UNIQUE INDEX tournament_game_names_key ON tournament_game_names (tenant_id, game_key, name_key);
