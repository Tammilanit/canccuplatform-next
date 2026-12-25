-- The fit check of an imported package (#1592; contracts/theming.md, The theme package): NULL when
-- the draft needs none; else the draft version the Theme studio last checked (null: not yet) and
-- the cut text and clipped glows it found there. Publish takes the draft only once the check of
-- its version found nothing.
ALTER TABLE theming_drafts ADD COLUMN fit_check jsonb;
