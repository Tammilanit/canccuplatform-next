-- The privacy delete's numbers (#1378): each delete takes the next numbers of its event, one per
-- in-game name of the person (one at least), so a removed person's placeholders (`removed_<n>`,
-- a walk-in's sheet key `p:removed_<n>`, a read's "Removed player <n>") are theirs alone and two
-- removed people, or one person under two names, never merge rows.
CREATE TABLE tournament_removed (
  tenant_id text NOT NULL DEFAULT NULLIF(current_setting('lanstage.tenant', true), ''),
  last integer NOT NULL,
  PRIMARY KEY (tenant_id)
);
ALTER TABLE tournament_removed ENABLE ROW LEVEL SECURITY;
ALTER TABLE tournament_removed FORCE ROW LEVEL SECURITY;
CREATE POLICY lanstage_tenant ON tournament_removed USING (tenant_id = NULLIF(current_setting('lanstage.tenant', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('lanstage.tenant', true), ''));
GRANT SELECT, INSERT, UPDATE ON tournament_removed TO lanstage_tournament_app;

-- Deletes before this one numbered per sheet and per match: an event starts past the highest
-- number they left (dev rows only), so a new placeholder never meets an old one. The tenant is
-- set per event because row-level security binds the migration role too.
DO $$
DECLARE t text;
BEGIN
  FOR t IN SELECT tenant_id FROM tournament_tenants LOOP
    PERFORM set_config('lanstage.tenant', t, true);
    INSERT INTO tournament_removed (tenant_id, last)
    SELECT t, COALESCE(max(COALESCE(m[1], m[2])::integer), 0)
    FROM (
      SELECT decisions::text || COALESCE(published::text, '') AS x FROM tournament_sheets
      UNION ALL SELECT read::text FROM tournament_screens WHERE read IS NOT NULL
    ) a, regexp_matches(a.x, 'removed_([0-9]{1,9})|[Rr]emoved player ([0-9]{1,9})', 'g') m;
  END LOOP;
  PERFORM set_config('lanstage.tenant', '', true);
END $$;
