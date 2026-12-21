"""The alert window (step 10 plan, The alert window): an event's alerts while it is live and
outside its quiet hours; platform alerts while any event is live or "Alerts on until …" is set."""

from __future__ import annotations

from datetime import UTC, date, datetime, timedelta

import pytest

from lanstage_admin.alert_window import (
    AlertsUntilInvalid,
    check_alerts_until,
    event_window,
    platform_window,
    quiet_now,
)

NOW = datetime(2026, 12, 20, 23, 30, tzinfo=UTC)


def quiet(start: datetime, end: datetime, **over: str) -> dict[str, str]:
    item = {
        "id": "q1",
        "kind": "quiet_hours",
        "status": "scheduled",
        "visibility": "public",
        "starts_at": start.isoformat(),
        "ends_at": end.isoformat(),
    }
    return item | over


def test_a_draft_or_archived_event_is_outside() -> None:
    assert event_window("live", quiet=False)
    assert not event_window("draft", quiet=False)
    assert not event_window("archived", quiet=False)


def test_quiet_hours_hold_an_event_s_alerts() -> None:
    assert not event_window("live", quiet=True)


def test_quiet_hours_start_and_end() -> None:
    hours = [quiet(NOW - timedelta(minutes=30), NOW + timedelta(hours=6))]
    assert quiet_now(hours, NOW)
    assert not quiet_now(hours, NOW - timedelta(minutes=31))
    assert not quiet_now(hours, NOW + timedelta(hours=6))


def test_only_scheduled_public_or_attendee_quiet_hours_count() -> None:
    span = (NOW - timedelta(minutes=1), NOW + timedelta(hours=1))
    assert quiet_now([quiet(*span, visibility="attendees")], NOW)
    assert not quiet_now([quiet(*span, visibility="crew")], NOW)
    assert not quiet_now([quiet(*span, status="cancelled")], NOW)
    assert not quiet_now([quiet(*span, kind="session")], NOW)
    assert not quiet_now([{"kind": "quiet_hours", "starts_at": "nonsense"}], NOW)


def test_platform_alerts_while_any_event_is_live() -> None:
    assert platform_window(any_live=True, alerts_until=None, now=NOW)
    # The last live event ending closes the window.
    assert not platform_window(any_live=False, alerts_until=None, now=NOW)


def test_the_switch_runs_out_by_itself_at_the_end_of_its_day() -> None:
    day = NOW.date()
    assert platform_window(any_live=False, alerts_until=day, now=NOW)
    tomorrow = datetime(2026, 12, 21, 0, 0, tzinfo=UTC)
    assert not platform_window(any_live=False, alerts_until=day, now=tomorrow)


def test_the_switch_names_a_day_at_most_14_days_ahead() -> None:
    today = NOW.date()
    assert check_alerts_until(today + timedelta(days=14), today) == date(2027, 1, 3)
    assert check_alerts_until(today, today) == today
    for bad in (today + timedelta(days=15), today - timedelta(days=1)):
        with pytest.raises(AlertsUntilInvalid):
            check_alerts_until(bad, today)
