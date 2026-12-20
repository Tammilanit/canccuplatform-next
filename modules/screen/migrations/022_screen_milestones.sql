-- The milestones each event's counts reached (contracts/screen.md, Milestones; #919). Additive.
-- One row per mark, written the first time a compose sees the count at or past it, so a mark is
-- fired once per event: a count that dips and comes back, a statistics reset, a restart or
-- another container never fires it again. Counts only, never who.
CREATE TABLE screen_milestones (
  tenant_id text NOT NULL DEFAULT NULLIF(current_setting('lanstage.tenant', true), ''),
  kind text NOT NULL CHECK (kind IN ('online', 'hours')),
  value integer NOT NULL CHECK (value > 0),
  reached_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, kind, value)
);

ALTER TABLE screen_milestones ENABLE ROW LEVEL SECURITY;
ALTER TABLE screen_milestones FORCE ROW LEVEL SECURITY;
CREATE POLICY lanstage_tenant ON screen_milestones USING (tenant_id = NULLIF(current_setting('lanstage.tenant', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('lanstage.tenant', true), ''));

GRANT SELECT, INSERT ON screen_milestones TO lanstage_screen_app;
