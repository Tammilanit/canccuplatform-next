-- The organiser's times (#1485; contracts/moments.md, Times on the screens). Additive: one column.
-- '{}' is every default (src/times.ts); a bad stored value reads as its default.
ALTER TABLE moments_priorities ADD COLUMN times jsonb NOT NULL DEFAULT '{}';
