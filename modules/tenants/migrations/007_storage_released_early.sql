-- A moved file's release that came before its forget (#1254; contracts/tenants.md, Event storage):
-- the module's release finds the file's bytes already out of the count and stops at 0, so what it
-- could not take is kept here, at most the module's bytes in the bucket, and the forget that counts
-- the file's bytes again takes it off first. The repair sets it back to 0. Additive only.
ALTER TABLE storage_counts ADD COLUMN IF NOT EXISTS released_early bigint NOT NULL DEFAULT 0
  CHECK (released_early >= 0);
