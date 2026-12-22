"""What needs you, on the control center and the crew desk (#744; the step 10 plan's L1, sheet 02):
the event's open incidents that are not muted, and the food orders closed but not called in, most
urgent first, four at most and "+n more" to Health, which keeps the full list of incidents. Each
row carries its one-tap way on, to the page where that action already lives."""

from __future__ import annotations

from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime
from typing import Any

from lanstage_kit.access import parse_time
from lanstage_kit.rights import Session
from lanstage_kit.ui import esc, local_time

from .alert_kinds import words
from .alert_rules import Incident
from .alert_views import meaning
from .pages import BASE

HEALTH = f"{BASE}/health-view"
SHOWN = 4
# Food's crew page for one order (pizza: /crew/orders/:id), for those the Food menu item lets in.
FOOD_RIGHTS = ("pizza.order.manage", "pizza.menu.write", "pizza.record.read")


@dataclass(frozen=True)
class Need:
    tone: str  # "down" or "late": the row's dot
    title: str
    meta: str
    action: tuple[str, str]  # (label, href)
    rank: tuple[int, int, str]  # acked, how bad, since: lower comes first
    more: str = HEALTH  # the page that lists every row of its kind, where "+n more" leads


def ranked(incidents: Iterable[Incident], now: datetime) -> list[Incident]:
    """Not acked before acked, a part down before one slow, then the oldest first: the order
    never moves a row for a later change of the same kind."""
    open_now = [i for i in incidents if not (i.muted_until and i.muted_until > now)]
    return sorted(open_now, key=lambda i: (i.acked_at is not None, i.state != "down", i.opened_at))


def incident_needs(incidents: Iterable[Incident], now: datetime, zone: str) -> list[Need]:
    found = []
    for inc in ranked(incidents, now):
        said = words(inc.kind, inc.name, subject=inc.subject, parts=inc.parts, detail=inc.detail)
        found.append(
            Need(
                "down" if inc.state == "down" else "late",
                said.title,
                meaning(inc, now, zone),
                ("Open", f"{HEALTH}/incidents/{inc.id}"),
                (
                    int(inc.acked_at is not None),
                    int(inc.state != "down"),
                    inc.opened_at.isoformat(),
                ),
            )
        )
    return found


def food_needs(
    session: Session, status: Mapping[str, Any] | None, now: datetime, zone: str
) -> list[Need]:
    """An order closed and not called in yet waits on someone at the food table."""
    if status is None or not any(session.has(r) for r in FOOD_RIGHTS):
        return []
    found = []
    for order in status.get("not_called_in") or ():
        closed = order.get("closed_at")
        at = parse_time(closed) if isinstance(closed, str) else now
        held = f"Held by {order['holder_name']}" if order.get("holder_name") else ""
        place = order.get("pizzeria_name") or ""
        closed_at = f"ordering closed at {local_time(at, zone):%H:%M}"
        found.append(
            Need(
                "late",
                f"Pizza order {order.get('seq')} is not called in yet",
                " · ".join(p for p in (held, place, closed_at) if p),
                ("Open order", f"/pizza/crew/orders/{order.get('id')}"),
                (0, 1, at.isoformat()),
                "/pizza/crew",  # Health never lists food orders: Food's crew page does
            )
        )
    return found


def needs_section(needs: Sequence[Need] | None, *, health: bool) -> str:
    """The band, or "" for a person who may see none of it (`needs` None). `health` adds the
    link to Health's full list."""
    if needs is None:
        return ""
    found = sorted(needs, key=lambda n: n.rank)
    count = f' <span class="lanstage-count">{len(found)}</span>'
    link = f'<a class="lanstage-head-link" href="{HEALTH}">Health →</a>' if health else ""
    head = (
        '<div class="lanstage-section-head"><h2 class="lanstage-card__title" id="home-needs-you">'
        f"Needs you{count if found else ''}</h2>{link}</div>"
    )
    if not found:
        body = '<p class="lanstage-pad lanstage-muted">Nothing needs you right now.</p>'
    else:
        rows = "".join(map(_row, found[:SHOWN]))
        more = len(found) - SHOWN
        if more > 0:
            # To the list of the first row left out: Health keeps the incidents, Food its orders.
            href = esc(found[SHOWN].more)
            rows += f'<li class="lanstage-needs__row"><a href="{href}">+{more} more</a></li>'
        body = f'<ul class="lanstage-list lanstage-needs">{rows}</ul>'
    return (
        f'<section aria-labelledby="home-needs-you">{head}'
        f'<div class="lanstage-card lanstage-card--flush">{body}</div></section>'
    )


def _row(need: Need) -> str:
    label, href = need.action
    return (
        '<li class="lanstage-list__row lanstage-needs__row">'
        f'<span class="lanstage-dot lanstage-dot--{need.tone}" aria-hidden="true"></span>'
        f'<span class="lanstage-list__main"><p class="lanstage-list__title">{esc(need.title)}</p>'
        f'<p class="lanstage-list__meta">{esc(need.meta)}</p></span>'
        '<a class="lanstage-button lanstage-button--primary lanstage-button--sm"'
        f' href="{esc(href)}" aria-label="{esc(label)}: {esc(need.title)}">{esc(label)}</a></li>'
    )
