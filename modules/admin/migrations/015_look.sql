-- Each person's own look for organiser pages (#1600, contracts/tenants.md): kept with the person
-- (admin's user row holds the person until #150), the same at every event; NULL until they pick.
ALTER TABLE admin_users ADD COLUMN IF NOT EXISTS look text
  CHECK (look IN ('device', 'dark', 'light', 'contrast'));
