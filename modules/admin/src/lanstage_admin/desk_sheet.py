"""The crew desk's day chips and its delay sheet (#744; the admin control room brief, sheet 03, A
and C). A day chip shows that day of the event; a delay chip opens the sheet over the day, where
the delay is picked from chips, never typed (the PO's look round, 2026-12-21). Its button opens the
agenda's own delay confirm with those minutes, which asks whether the later items move too and
whether attendees are told, so the change and its audit stay the agenda's. The pages run no
script: each chip is a link, and the sheet is drawn by the server."""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from datetime import date, datetime, timedelta
from typing import Any
from urllib.parse import urlencode

from lanstage_kit.ui import esc, local_time

from .pages import BASE
from .tiles import _at

DESK = f"{BASE}/desk"
SHEET_CHIPS = (5, 10, 15, 30)


def desk_href(day: date, **more: Any) -> str:
    return f"{DESK}?{urlencode({'day': day.isoformat(), **more})}"


def delay_href(day: date, item: str, minutes: int) -> str:
    return desk_href(day, delay=item, minutes=minutes) + "#desk-delay"


def day_chips(days: Sequence[date], shown: date, today: date) -> str:
    """One chip per day of the event; none for a one-day event, whose desk is always today."""
    if len(days) < 2:
        return ""
    chips = []
    for d in days:
        label = f"{d:%a %-d}" + (" · today" if d == today else "")
        current = ' aria-current="page"' if d == shown else ""
        chips.append(f'<a class="lanstage-chip" href="{esc(desk_href(d))}"{current}>{label}</a>')
    return (
        f'<nav class="lanstage-chips lanstage-desk__days" aria-label="Days">{"".join(chips)}</nav>'
    )


def event_days(starts: str | None, ends: str | None, zone: str) -> list[date]:
    """The event's days in its own time zone, at most a fortnight of them."""
    if not starts or not ends:
        return []
    first, last = local_time(starts, zone).date(), local_time(ends, zone).date()
    count = min((last - first).days, 13) + 1
    return [first + timedelta(days=n) for n in range(max(count, 0))]


def delay_sheet(
    item: Mapping[str, Any], minutes: int | None, day: date, zone: str, now: datetime
) -> str:
    """The caller opens it only on an item that may still move: one to come, or a running one
    with an end. A running item keeps its start and only its end moves (contracts/agenda.md,
    Delay), so its sheet shows the new end, never a start already past."""
    starts, ends = _at(item, "starts_at"), _at(item, "ends_at")
    assert starts is not None
    running = starts <= now and ends is not None
    moves, word = (ends, "end") if running else (starts, "start")
    assert moves is not None
    title = str(item.get("title") or "the item")
    at = local_time(starts, zone)
    where = f" · {item['location']}" if item.get("location") else ""
    chips = "".join(
        f'<a class="lanstage-chip" href="{esc(delay_href(day, str(item["id"]), m))}"'
        + (' aria-current="true"' if m == minutes else "")
        + f">+{m} min</a>"
        for m in SHEET_CHIPS
    )
    if minutes in SHEET_CHIPS:
        assert minutes is not None
        then = local_time(moves + timedelta(minutes=minutes), zone)
        confirm = f"/agenda/items/{item['id']}/delay?{urlencode({'minutes': minutes})}"
        picked = (
            f'<p class="lanstage-sheet__then">New {word}: {then:%H:%M}</p>'
            '<p class="lanstage-muted lanstage-small">Next, choose whether the later items move'
            " too and whether attendees are told.</p>"
            f'<a class="lanstage-button lanstage-button--primary lanstage-button--block"'
            f' href="{esc(confirm)}">Delay {minutes} min</a>'
        )
    else:
        picked = f'<p class="lanstage-muted">Pick how much later it {word}s.</p>'
    return (
        '<div class="lanstage-sheet-backdrop lanstage-desk__sheet" id="desk-delay">'
        '<section class="lanstage-card lanstage-sheet" role="dialog" aria-modal="true"'
        ' aria-labelledby="desk-delay-title">'
        f'<h2 class="lanstage-card__title" id="desk-delay-title">Delay {esc(title)}</h2>'
        f'<p class="lanstage-list__meta">{at:%H:%M}{esc(where)}</p>'
        f'<div class="lanstage-chips" role="group" aria-label="How much later">{chips}</div>'
        f"{picked}"
        f'<a class="lanstage-button lanstage-button--secondary lanstage-button--block"'
        f' href="{esc(desk_href(day))}">Cancel</a></section></div>'
    )
