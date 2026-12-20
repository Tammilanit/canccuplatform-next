"""The alert window (step 10 plan, The alert window; PO's note on U3: alerts only during the
events, or during development phases): what may be delivered now. The engine and its incidents
run all the time; the window holds only delivery.

- An event's alerts while it is `live` and outside its quiet hours (the agenda's `quiet_hours`).
- Platform alerts while any event is live, or while the superadmin's "Alerts on until …" names
  today or a later day (at most 14 days ahead; it ends by itself at the end of that day, UTC).
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping
from datetime import UTC, date, datetime, timedelta
from typing import Any

MAX_DAYS_AHEAD = 14
QUIET_KIND = "quiet_hours"
# As Notify counts them (contracts/notify.md, Delivery rules): crew items do not quiet anything.
QUIET_VISIBILITIES = frozenset({"public", "attendees"})


class AlertsUntilInvalid(ValueError):
    pass


def event_window(status: str, *, quiet: bool) -> bool:
    """Draft and archived events are outside by the same rule (E10)."""
    return status == "live" and not quiet


def platform_window(*, any_live: bool, alerts_until: date | None, now: datetime) -> bool:
    return any_live or (alerts_until is not None and now.astimezone(UTC).date() <= alerts_until)


def check_alerts_until(day: date, today: date) -> date:
    if day < today:
        raise AlertsUntilInvalid("the day has passed")
    if day > today + timedelta(days=MAX_DAYS_AHEAD):
        raise AlertsUntilInvalid(f"at most {MAX_DAYS_AHEAD} days ahead")
    return day


def _time(value: Any) -> datetime | None:
    if not isinstance(value, str):
        return None
    try:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None
    return parsed if parsed.tzinfo else None


def quiet_now(items: Iterable[Mapping[str, Any]], now: datetime) -> bool:
    """Whether a scheduled `quiet_hours` item seen by guests or attendees runs now."""
    for item in items:
        if item.get("kind") != QUIET_KIND or item.get("status") != "scheduled":
            continue
        if item.get("visibility") not in QUIET_VISIBILITIES:
            continue
        starts, ends = _time(item.get("starts_at")), _time(item.get("ends_at"))
        if starts is not None and ends is not None and starts <= now < ends:
            return True
    return False
