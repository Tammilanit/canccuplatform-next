-- Additive (#1303): who carries each alert to Discord, and the event's alert webhook
-- (contracts/admin.md, Delivery).
--
-- A delivery is one `admin.alert.*` event the engine marked `deliver`: the bot claims it, the
-- webhook fallback takes what the bot left, and one no route took waits for its next try. An
-- event's are its own, under RLS; the platform's belong to no event (a global table on
-- scripts/tenancy-global-tables.txt). The webhook is the event's secret, sealed with the kit's
-- secrets key, never readable back: only its last four characters are shown.

CREATE TABLE IF NOT EXISTS admin_alert_deliveries (
  tenant_id text NOT NULL DEFAULT NULLIF(current_setting('lanstage.tenant', true), ''),
  event_id text NOT NULL,
  incident_id text NOT NULL,
  type text NOT NULL,
  data jsonb NOT NULL,
  created_at timestamptz NOT NULL,
  state text NOT NULL DEFAULT 'waiting',
  next_at timestamptz,
  sent_at timestamptz,
  how text,
  message_id text,
  count integer NOT NULL DEFAULT 0,
  PRIMARY KEY (tenant_id, event_id)
);
CREATE INDEX IF NOT EXISTS admin_alert_deliveries_incident
  ON admin_alert_deliveries (tenant_id, incident_id, created_at);
ALTER TABLE admin_alert_deliveries ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_alert_deliveries FORCE ROW LEVEL SECURITY;
CREATE POLICY lanstage_tenant ON admin_alert_deliveries
  USING (tenant_id = NULLIF(current_setting('lanstage.tenant', true), ''))
  WITH CHECK (tenant_id = NULLIF(current_setting('lanstage.tenant', true), ''));

CREATE TABLE IF NOT EXISTS admin_platform_alert_deliveries (
  event_id text PRIMARY KEY,
  incident_id text NOT NULL,
  type text NOT NULL,
  data jsonb NOT NULL,
  created_at timestamptz NOT NULL,
  state text NOT NULL DEFAULT 'waiting',
  next_at timestamptz,
  sent_at timestamptz,
  how text,
  message_id text,
  count integer NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS admin_platform_alert_deliveries_incident
  ON admin_platform_alert_deliveries (incident_id, created_at);

CREATE TABLE IF NOT EXISTS admin_alert_webhooks (
  tenant_id text PRIMARY KEY DEFAULT NULLIF(current_setting('lanstage.tenant', true), ''),
  sealed text NOT NULL,
  last4 text NOT NULL,
  set_by text NOT NULL,
  set_at timestamptz NOT NULL
);
ALTER TABLE admin_alert_webhooks ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_alert_webhooks FORCE ROW LEVEL SECURITY;
CREATE POLICY lanstage_tenant ON admin_alert_webhooks
  USING (tenant_id = NULLIF(current_setting('lanstage.tenant', true), ''))
  WITH CHECK (tenant_id = NULLIF(current_setting('lanstage.tenant', true), ''));

GRANT SELECT, INSERT, UPDATE, DELETE ON admin_alert_deliveries, admin_platform_alert_deliveries,
  admin_alert_webhooks TO lanstage_admin_app;
