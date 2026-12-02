-- Box settings per layout and the zone's pool (contracts/screen.md, Box settings per layout and
-- The pool; #923 D1, D12). Additive: `regions` stays the zone's own layout's, so no row changes;
-- every other layout starts with no settings of its own and its boxes pick from the pool.
ALTER TABLE screen_zones ADD COLUMN regions_by_layout jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE screen_zones ADD COLUMN pool jsonb NOT NULL DEFAULT '{"exclude": []}'::jsonb;
