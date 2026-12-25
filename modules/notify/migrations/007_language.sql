-- Finnish, part 1 (#1601, D15 A). Additive: two nullable columns.

-- A member's own language for the attendee pages and their alerts: 'en' or 'fi'; NULL follows
-- the event's (admin's `language`). A guest's choice stays in their browser's cookie.
ALTER TABLE notify_people ADD COLUMN IF NOT EXISTS language text
  CHECK (language IN ('en', 'fi'));

-- A notification's title and body in the other languages its trigger wrote them in, by language:
-- {"fi": {"title": "...", "body": "..."}}. NULL or a language left out reads `title` and `body`.
ALTER TABLE notify_notifications ADD COLUMN IF NOT EXISTS translations jsonb;
