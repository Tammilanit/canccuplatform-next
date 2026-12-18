-- The one LAN hostname a superadmin approved for the event's wiki check (contracts/tenants.md,
-- Approved LAN hostnames; #1264). Null: none, so the games module never fetches a private address.
-- Additive only.
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS wiki_lan_hostname text;
