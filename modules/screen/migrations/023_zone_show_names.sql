-- Whether the zone's screens name who plays (contracts/screen.md, Names on a screen; #1494):
-- Playing now's and the hot game's players by their nick. Additive: on for every zone, as the
-- product owner chose (names by default, a screen switches them off in Studio).
-- IF NOT EXISTS so a revert (which leaves the column) followed by a re-land cannot fail on it.
ALTER TABLE screen_zones ADD COLUMN IF NOT EXISTS show_names boolean NOT NULL DEFAULT true;
