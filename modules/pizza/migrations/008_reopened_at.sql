-- #1696: when an order was last reopened. An order reopened after its close time without a new
-- time no longer closes by itself: its holder and then the crew are reminded that it is still
-- open, counted from this. Null for an order never reopened. A column only (additive).
-- After a revert the column and the ledger row stay (the kit skips a name already in the ledger): a
-- re-land with a changed body needs a new migration name, or an explicit DROP COLUMN migration.
ALTER TABLE pizza_orders ADD COLUMN reopened_at timestamptz;
