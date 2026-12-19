-- Additive (#1301): sign-in on the superadmin hostname. A flow started there may finish only
-- there, and its session is bound to the platform, never to a tenant; the session keeps the
-- Discord two-factor its sign-in reported, which `superadmin` needs (contracts/admin.md, Session
-- and rights). Every existing flow and session is a tenant-side one: false.
ALTER TABLE admin_sign_in_flows ADD COLUMN IF NOT EXISTS platform boolean NOT NULL DEFAULT false;
ALTER TABLE admin_sessions ADD COLUMN IF NOT EXISTS platform boolean NOT NULL DEFAULT false;
ALTER TABLE admin_sessions ADD COLUMN IF NOT EXISTS mfa_enabled boolean NOT NULL DEFAULT false;
