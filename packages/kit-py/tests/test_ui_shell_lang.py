"""A bare shell page in a visitor's language (#1655): admin's "You were signed out" is a state of
the sign-in page visitors meet, so its shell says its language and the header's words follow."""

from __future__ import annotations

from datetime import UTC, datetime

from lanstage_kit.ui import shell_page
from lanstage_kit.ui_base import EventInfo

NOW = datetime(2026, 11, 14, 18, 42, tzinfo=UTC)
LIVE = EventInfo(
    "Demo Event", "live", starts_at="2026-11-14T10:00:00Z", ends_at="2026-11-15T16:00:00Z"
)


def test_a_bare_shell_says_its_language_and_its_header_follows() -> None:
    doc = shell_page("Kirjauduttu ulos", "<p>x</p>", event=LIVE, plain=True, now=NOW, lang="fi")
    assert '<html lang="fi">' in doc
    assert "Käynnissä" in doc and "la 14.11. \u2013 su 15.11." in doc and ">18.42<" in doc


def test_an_archived_events_banner_and_a_missing_event_in_finnish() -> None:
    gone = EventInfo("Demo Event", "archived")
    doc = shell_page("x", "<p>x</p>", event=gone, plain=True, now=NOW, lang="fi")
    assert "<b>Arkistoitu.</b> Demo Event on päättynyt. Vain luku." in doc
    assert "Tapahtuma" in shell_page("x", "<p>x</p>", plain=True, now=NOW, lang="fi")


def test_english_stays_the_default() -> None:
    doc = shell_page("Signed out", "<p>x</p>", event=LIVE, plain=True, now=NOW)
    assert '<html lang="en">' in doc and "Live" in doc and ">18:42<" in doc
    gone = shell_page("x", "<p>x</p>", event=EventInfo(None, "archived"), plain=True, now=NOW)
    assert "<b>Archived.</b> The event has ended. Read only." in gone
