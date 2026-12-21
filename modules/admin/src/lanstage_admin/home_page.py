"""The control center's two cards under its tiles (#744; the admin control room brief, sheet 02):
Modules, how many parts are on and which are off, and Event basics, the event in one line; each
with its link to the Event page, where both are changed. The pages themselves are in the menu, so
the home lists none of them (the PO's look round, 2026-12-21)."""

from __future__ import annotations

from collections.abc import Mapping
from typing import Any

from lanstage_kit.ui import EventInfo, date_range, esc

from .event_views import ALWAYS_ON, OTHERS
from .pages import BASE
from .zones import zone_label

EVENT_PAGE = f"{BASE}/event"
EVENT_RIGHTS = ("tenants.event.write", "admin.settings.read")


def page_head(title: str, end: str = "") -> str:
    """The homes' own title row, as the frames draw it: the title, and at its end the control
    center's state or the crew desk's day chips, with no line under it (the PO's look round,
    2026-12-21), so the pages are drawn `plain` and say what they are for by what they show."""
    return (
        f'<div class="lanstage-home-head"><h1 class="lanstage-pagehead__title">{esc(title)}</h1>'
        f"{end}</div>"
    )


def _card(key: str, title: str, line: str, href: str, link: str) -> str:
    return (
        f'<section class="lanstage-card" aria-labelledby="home-{key}">'
        f'<h2 class="lanstage-card__title" id="home-{key}">{esc(title)}</h2>'
        f'<p class="lanstage-muted">{esc(line)}</p>'
        f'<a class="lanstage-head-link" href="{esc(href)}">{esc(link)} →</a></section>'
    )


def switched_off(flags: Mapping[str, Any] | None) -> list[str]:
    """The modules switched off for the event: a part is on unless its `<module>.enabled` flag
    says otherwise (event_views.modules), and on too while the switches do not answer."""
    switches = dict(flags.get("flags", {})) if flags is not None else {}
    return [
        k.removesuffix(".enabled")
        for k, v in switches.items()
        if k.endswith(".enabled") and v is False
    ]


def modules_card(flags: Mapping[str, Any] | None) -> str:
    if flags is None:
        line = "The module switches didn't answer."
    else:
        gone = switched_off(flags)
        off = [name for module, name in OTHERS if module in gone]
        on = len(ALWAYS_ON) + len(OTHERS) - len(off)
        line = f"{on} on · {len(off)} off" + (f" ({', '.join(off)})" if off else "")
    return _card("modules", "Modules", line, f"{EVENT_PAGE}#modules", "Manage modules")


def basics_card(event: Mapping[str, Any]) -> str:
    zone = str(event.get("time_zone") or "UTC")
    info = EventInfo(
        name=event.get("name"),
        status=str(event.get("status") or "live"),
        time_zone=zone,
        starts_at=event.get("starts_at"),
        ends_at=event.get("ends_at"),
    )
    venue = event.get("venue")
    place = venue.get("name") if isinstance(venue, Mapping) else None
    parts = (date_range(info) or "No dates yet", zone_label(zone), place)
    line = " · ".join(p for p in parts if p)
    return _card("basics", "Event basics", line, EVENT_PAGE, "Edit basics")
