-- Who set the person's ticker line (contracts/screen.md, Ticker; #878): their platform name as it
-- was then, kept with the line and cleared with it. Additive: a line saved before has none, and
-- the Studio and the bot then name no one rather than guess.
-- The migration ledger never runs 024 again, so a revert must drop the column in a new
-- migration (old code leaves stale names in it) and a re-land must add it back in another.
ALTER TABLE screen_ticker ADD COLUMN IF NOT EXISTS set_by_name text;
