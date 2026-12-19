-- The dev-only test-run cleanup (#1034; contracts/agenda.md, Dev only) removes a Test Cup's items
-- with their log, fired reminders and last post. These three were append-only for the app role;
-- the plain grant applies on every server, and only the dev-only route uses it (the route is not
-- there unless LANSTAGE_VERSION is dev). The maintainer chose this over a definer function (#1034, Q2).
GRANT DELETE ON agenda_changes, agenda_reminders_fired, agenda_last_post TO lanstage_agenda_app;
