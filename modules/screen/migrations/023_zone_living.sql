-- The living layout (contracts/screen.md, The living layout; #1496). Additive.
-- `living_known`: false for every zone saved before; such a row is read through the change-over
-- rule (zones-living.ts) and written with its value read on its next save. No UPDATE backfill:
-- the migrator runs under forced RLS and would see no event's rows.
ALTER TABLE screen_zones ADD COLUMN living_known boolean NOT NULL DEFAULT false;

-- One row per living zone: the shape playing, since when, the wish and a change due at T, so
-- every container and screen agrees, also after a restart. Written only by the live compose,
-- with a compare-and-set (shape-store.ts). Times in ms since the epoch. A row whose `epoch` is not
-- the zone's (a zone removed and made again under its key) counts as none.
CREATE TABLE screen_zone_shapes (
  tenant_id text NOT NULL DEFAULT NULLIF(current_setting('lanstage.tenant', true), ''),
  zone_key text NOT NULL,
  epoch text NOT NULL,
  shape text NOT NULL CHECK (shape IN ('big', 'busy', 'six', 'quiet')),
  since bigint NOT NULL,
  wanted text NOT NULL CHECK (wanted IN ('big', 'busy', 'six', 'quiet')),
  wanted_since bigint NOT NULL,
  photo_key text,
  photo_at bigint,
  pending jsonb,
  PRIMARY KEY (tenant_id, zone_key)
);

ALTER TABLE screen_zone_shapes ENABLE ROW LEVEL SECURITY;
ALTER TABLE screen_zone_shapes FORCE ROW LEVEL SECURITY;
CREATE POLICY lanstage_tenant ON screen_zone_shapes USING (tenant_id = NULLIF(current_setting('lanstage.tenant', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('lanstage.tenant', true), ''));

GRANT SELECT, INSERT, UPDATE, DELETE ON screen_zone_shapes TO lanstage_screen_app;
