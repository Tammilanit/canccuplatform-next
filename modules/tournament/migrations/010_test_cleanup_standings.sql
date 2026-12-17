-- The test-run cleanup's ledger remembers that moments dropped the Test Cup's standings until the
-- default cup's are sent again (#1253): a run stopped in between, or whose send failed, leaves the
-- rerun nothing to count, and the screens would show "Collecting standings…" for good. Additive.
ALTER TABLE tournament_test_cleanups ADD COLUMN standings_owed boolean NOT NULL DEFAULT false;
