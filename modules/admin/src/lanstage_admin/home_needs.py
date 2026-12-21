"""What needs you, on the control center and the crew desk (#744; the step 10 plan's L1): the
event's open incidents that are not muted, most urgent first, four at most and "+n more" to Health,
which keeps the full list with its actions."""

from __future__ import annotations

from collections.abc import Iterable
from datetime import datetime

from lanstage_kit.ui import esc, icon

from .alert_kinds import words
from .alert_rules import Incident
from .alert_views import meaning
from .pages import BASE

HEALTH = f"{BASE}/health-view"
SHOWN = 4


def ranked(incidents: Iterable[Incident], now: datetime) -> list[Incident]:
    """Not acked before acked, a part down before one slow, then the oldest first: the order
    never moves a row for a later change of the same kind."""
    open_now = [i for i in incidents if not (i.muted_until and i.muted_until > now)]
    return sorted(open_now, key=lambda i: (i.acked_at is not None, i.state != "down", i.opened_at))


def needs_section(incidents: list[Incident] | None, now: datetime, zone: str) -> str:
    """The section, or "" for a person who may not open Health (`incidents` None)."""
    if incidents is None:
        return ""
    found = ranked(incidents, now)
    count = f' <span class="lanstage-badge lanstage-badge--down">{len(found)}</span>'
    head = (
        '<h2 class="lanstage-card__title" id="home-needs-you">'
        f"Needs you{count if found else ''}</h2>"
    )
    if not found:
        body = '<p class="lanstage-pad lanstage-muted">Nothing needs you right now.</p>'
    else:
        rows = "".join(_row(i, now, zone) for i in found[:SHOWN])
        more = len(found) - SHOWN
        if more > 0:
            rows += (
                f'<a class="lanstage-list__row" href="{HEALTH}"><span class="lanstage-list__main">'
                f'<p class="lanstage-list__title">+{more} more</p>'
                '<p class="lanstage-list__meta">Health has every one.</p></span>'
                f'<span class="lanstage-list__end">{icon("right")}</span></a>'
            )
        body = f'<div class="lanstage-list">{rows}</div>'
    return (
        f'<section aria-labelledby="home-needs-you">{head}'
        f'<div class="lanstage-card lanstage-card--flush">{body}</div></section>'
    )


def _row(inc: Incident, now: datetime, zone: str) -> str:
    said = words(inc.kind, inc.name, subject=inc.subject, parts=inc.parts, detail=inc.detail)
    return (
        f'<a class="lanstage-list__row" href="{HEALTH}/incidents/{esc(inc.id)}">'
        f'<span class="lanstage-list__main"><p class="lanstage-list__title">{esc(said.title)}</p>'
        f'<p class="lanstage-list__meta">{esc(meaning(inc, now, zone))}</p></span>'
        f'<span class="lanstage-list__end">{icon("right")}</span></a>'
    )
