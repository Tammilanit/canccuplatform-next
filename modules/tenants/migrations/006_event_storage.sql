-- Per-event storage (#949, docs/plans/issue-949.md; contracts/tenants.md, Event storage): the
-- event's S3 bucket settings and the files offered to it. Additive only.

-- One row per bucket setting the event has had. The current one is the row with retired_at NULL;
-- a retired one stays while files in its bucket still point at it (Q3 A: a change applies to new
-- files only). secret_sealed is a kit SecretBox token, aad tenants:storage:<tenant>:<id>.
-- set_by says who set it: an event admin's target must pass the address guard at every
-- connection; the superadmin's may be private (a MinIO at the venue).
CREATE TABLE IF NOT EXISTS storage_targets (
  tenant_id text NOT NULL DEFAULT NULLIF(current_setting('lanstage.tenant', true), '') REFERENCES tenants (id),
  id bigserial NOT NULL,
  endpoint text NOT NULL,
  region text NOT NULL,
  bucket text NOT NULL,
  prefix text NOT NULL DEFAULT '',
  path_style boolean NOT NULL DEFAULT true,
  access_key_id text NOT NULL,
  secret_sealed text NOT NULL,
  set_by text NOT NULL CHECK (set_by IN ('event', 'platform')),
  tested_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  retired_at timestamptz,
  PRIMARY KEY (tenant_id, id)
);

CREATE UNIQUE INDEX IF NOT EXISTS storage_targets_current ON storage_targets (tenant_id)
  WHERE retired_at IS NULL;

ALTER TABLE storage_targets ENABLE ROW LEVEL SECURITY;
ALTER TABLE storage_targets FORCE ROW LEVEL SECURITY;
CREATE POLICY lanstage_tenant ON storage_targets USING (tenant_id = NULLIF(current_setting('lanstage.tenant', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('lanstage.tenant', true), ''));

GRANT SELECT, INSERT, UPDATE ON storage_targets TO lanstage_tenants_app;
GRANT USAGE ON SEQUENCE storage_targets_id_seq TO lanstage_tenants_app;

-- One row per file a module offered while the event had a bucket. pending: on the platform,
-- waiting for the mover; stored: in the bucket, its local copy deleted and its bytes released
-- from the quota; deleting: the module deleted it, the bucket copy goes next. generation makes
-- the last call win when a file is offered, deleted and offered again during an upload.
CREATE TABLE IF NOT EXISTS storage_items (
  tenant_id text NOT NULL DEFAULT NULLIF(current_setting('lanstage.tenant', true), '') REFERENCES tenants (id),
  module text NOT NULL,
  path text NOT NULL,
  bytes bigint NOT NULL CHECK (bytes >= 0),
  generation bigint NOT NULL DEFAULT 1,
  target_id bigint NOT NULL,
  state text NOT NULL CHECK (state IN ('pending', 'stored', 'deleting')),
  attempts integer NOT NULL DEFAULT 0,
  next_try_at timestamptz NOT NULL DEFAULT now(),
  claimed_until timestamptz,
  last_error text,
  failing_since timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, module, path),
  FOREIGN KEY (tenant_id, target_id) REFERENCES storage_targets (tenant_id, id)
);

CREATE INDEX IF NOT EXISTS storage_items_due ON storage_items (tenant_id, state, next_try_at);

ALTER TABLE storage_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE storage_items FORCE ROW LEVEL SECURITY;
CREATE POLICY lanstage_tenant ON storage_items USING (tenant_id = NULLIF(current_setting('lanstage.tenant', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('lanstage.tenant', true), ''));

GRANT SELECT, INSERT, UPDATE, DELETE ON storage_items TO lanstage_tenants_app;
