-- Who set the person's ticker line (contracts/screen.md, Ticker; #878): their platform name as it
-- was then, kept with the line and cleared with it. Additive: a line saved before has none, and
-- the Studio and the bot then name no one rather than guess.
-- IF NOT EXISTS so a revert (which leaves the column) followed by a re-land cannot fail on it.
ALTER TABLE screen_ticker ADD COLUMN IF NOT EXISTS set_by_name text;
