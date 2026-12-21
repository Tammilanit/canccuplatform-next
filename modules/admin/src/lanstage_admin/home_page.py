"""The home's sections every role's home shares (#782 part B, plan D6; #744): the event at a glance
with a link to its Event page, its screens with each zone's live view, and the pages the person may
open. The PO asked for the screens "already on the front page of /admin" (2026-11-23), so the
control center keeps them below its tiles. The homes themselves: control_center.py, crew_desk.py,
and home_routes.py, which picks one by role."""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from typing import Any

from lanstage_kit.rights import Session
from lanstage_kit.ui import EventInfo, date_range, esc, icon, menu_for, notice

from .pages import BASE
from .zones import zone_label

EVENT_PAGE = f"{BASE}/event"
PAIR = f"{BASE}/screen/devices#pair="
EVENT_RIGHTS = ("tenants.event.write", "admin.settings.read")
DESCRIPTION = "Where to start: the event at a glance, its screens and every page your role opens."
# A line under each page's name, in the reader's words.
ABOUT = {
    "agenda": "The event's schedule, as attendees and the screens show it.",
    "notify": "What attendees can be notified about.",
    "announce": "Messages that pop up on the screens and phones.",
    "food": "The day's food orders, pizzerias and menus.",
    "screen": "Zones, screens, the ticker and what plays.",
    "theme": "The event's colours, fonts and logo.",
    "settings": "Each part's settings and event access.",
    "health": "Whether every part of the platform is running.",
    "profile": "Load or save the whole event as one file.",
    "people": "Who has a role in the event.",
    "integrations": "Keys for outside services, such as the Food AI reader.",
}


def _row(href: str, ico: str, title: str, about: str, *, external: bool = False) -> str:
    target = ' target="_blank" rel="noopener"' if external else ""
    return (
        f'<a class="lanstage-list__row" href="{esc(href)}"{target}>'
        f'<span class="lanstage-list__icon">{icon(ico)}</span>'
        f'<span class="lanstage-list__main"><p class="lanstage-list__title">{esc(title)}</p>'
        f'<p class="lanstage-list__meta">{esc(about)}</p></span>'
        f'<span class="lanstage-list__end">{icon("right")}</span></a>'
    )


def _section(title: str, body: str) -> str:
    """A heading over a flush card of links (the list runs to the card's edges)."""
    key = title.lower().replace(" ", "-")
    return (
        f'<section aria-labelledby="home-{key}"><h2 class="lanstage-card__title" id="home-{key}">'
        f'{esc(title)}</h2><div class="lanstage-card lanstage-card--flush">{body}</div></section>'
    )


def event_section(event: Mapping[str, Any]) -> str:
    zone = str(event.get("time_zone") or "UTC")
    info = EventInfo(
        name=event.get("name"),
        status=str(event.get("status") or "live"),
        time_zone=zone,
        starts_at=event.get("starts_at"),
        ends_at=event.get("ends_at"),
    )
    when = date_range(info) or "No dates yet"
    about = f"{when} · {zone_label(zone)}"
    row = _row(EVENT_PAGE, "box", f"{info.name or 'The event'}: details", about)
    return _section("Event basics", f'<div class="lanstage-list">{row}</div>')


def screens_section(session: Session, zones: Sequence[tuple[str, str]] | None) -> str:
    """Each zone's live view; the Screens tile above leads to the Screen studio."""
    rows = [
        _row(f"/screen/zones/{key}", "monitor", name, "Open the live view", external=True)
        for key, name in zones or ()
    ]
    if session.has("screen.devices.pair"):
        rows.append(_row(PAIR, "plus", "Pair a screen", "Connect a new screen with its code."))
    if zones is None:
        warn = notice("warn", "Screens didn't answer.", "Open the Screen studio.")
    elif not zones:
        warn = notice("info", "No zones yet.", "Add one in the Screen studio.")
    else:
        warn = ""
    return _section("Screens", f'{warn}<div class="lanstage-list">{"".join(rows)}</div>')


def pages_section(session: Session, skip: set[str]) -> str:
    rows = [
        _row(item["href"], item["icon"], item["label"], ABOUT.get(item["id"], ""))
        for group in menu_for(session)
        for item in group["items"]
        if item["id"] not in skip
    ]
    return _section("Your pages", f'<div class="lanstage-list">{"".join(rows)}</div>')


def may_see_screens(session: Session) -> bool:
    return any(i["id"] == "screen" for g in menu_for(session) for i in g["items"])
