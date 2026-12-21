"""The organiser control center (#744; the admin control room brief, sheet 02, U1, L1, D1, E2):
`/admin/` for the owner and organisers. Quick actions, then now and next from the run of show
beside what needs you, then a tile per part with its live status, then the event's basics, its
screens' live views and the other pages. Every part answers on its own: one that does not says so
on its tile and the rest of the page draws."""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import replace
from datetime import datetime
from typing import Any

from lanstage_kit.rights import Session
from lanstage_kit.ui import esc, icon, notice

from .alert_rules import Incident
from .crew_desk import readable
from .home_needs import needs_section
from .home_page import EVENT_RIGHTS, event_section, may_see_screens, pages_section, screens_section
from .pages import BASE
from .tiles import Reads, Tile, now_and_next, tiles_for, when

DESK = f"{BASE}/desk"
# The rights that make someone an organiser here: the event's settings are theirs alone; crew
# presets never hold them (presets.py).
ORGANISER = "admin.settings.read"


def is_organiser(session: Session) -> bool:
    return session.has(ORGANISER)


def _button(href: str, ico: str, label: str, primary: bool = False) -> str:
    kind = "primary" if primary else "secondary"
    return (
        f'<a class="lanstage-button lanstage-button--{kind}" href="{esc(href)}">'
        f"{icon(ico)}{label}</a>"
    )


def quick_actions(session: Session, upcoming: Sequence[Mapping[str, Any]]) -> str:
    """What organisers do most, each where it already lives; only those the person may do."""
    found = []
    if session.has("moments.announce"):
        found.append(_button("/moments/announce", "megaphone", "Announce", primary=True))
    if session.has("agenda.items.write"):
        found.append(_button("/agenda/add", "plus", "Add to run of show"))
        if upcoming:
            href = f"/agenda/items/{upcoming[0]['id']}/delay"
            found.append(_button(href, "clock", "Delay next item"))
    if session.has("moments.take"):
        found.append(_button("/moments/on-air", "monitor", "Fire a moment"))
    found.append(_button(DESK, "calendar", "Crew desk"))
    return f'<nav class="lanstage-quick" aria-label="Quick actions">{"".join(found)}</nav>'


def _item_line(item: Mapping[str, Any], now: datetime, zone: str) -> str:
    starts = when(str(item["starts_at"]), now, zone)
    ends = f"\u2013{when(str(item['ends_at']), now, zone)}" if item.get("ends_at") else ""
    where = f" · {item['location']}" if item.get("location") else ""
    late = int(item.get("delay_minutes") or 0)
    delay = f" · {late:+d} min" if late else ""
    return (
        f'<p class="lanstage-list__title">{esc(item.get("title"))}</p>'
        f'<p class="lanstage-list__meta">{esc(starts + ends + where + delay)}</p>'
    )


def now_next_section(items: list[dict[str, Any]] | None, now: datetime, zone: str) -> str:
    head = '<h2 class="lanstage-card__title" id="home-now">Now and next</h2>'
    if items is None:
        body = notice(
            "warn",
            "The run of show didn't answer.",
            "Open it to check.",
            '<a class="lanstage-button lanstage-button--secondary" href="/agenda/">Run of show</a>',
        )
        return f'<section aria-labelledby="home-now">{head}{body}</section>'
    current, upcoming = now_and_next(items, now)

    def rows(label: str, found: list[dict[str, Any]], empty: str) -> str:
        lines = "".join(
            f'<div class="lanstage-list__row"><span class="lanstage-list__main">'
            f"{_item_line(i, now, zone)}</span></div>"
            for i in found
        )
        if not found:
            lines = (
                '<div class="lanstage-list__row"><span class="lanstage-list__main">'
                f'<p class="lanstage-list__meta">{esc(empty)}</p></span></div>'
            )
        return (
            f'<p class="lanstage-overline lanstage-pad">{label}</p>'
            f'<div class="lanstage-list">{lines}</div>'
        )

    body = rows("Now", current, "Nothing running.") + rows("Next", upcoming, "Nothing planned.")
    foot = (
        '<a class="lanstage-list__row" href="/agenda/"><span class="lanstage-list__main">'
        '<p class="lanstage-list__title">Run of show</p></span>'
        f'<span class="lanstage-list__end">{icon("right")}</span></a>'
    )
    return (
        f'<section aria-labelledby="home-now">{head}'
        f'<div class="lanstage-card lanstage-card--flush">{body}'
        f'<div class="lanstage-list">{foot}</div></div></section>'
    )


def _tile(t: Tile) -> str:
    tone = f" lanstage-stat--{t.tone}" if t.tone in ("ok", "down") else ""
    tone = " lanstage-stat--degraded" if t.tone == "late" else tone
    return (
        f'<a class="lanstage-card lanstage-stat lanstage-tile{tone}" href="{esc(t.href)}"'
        f' data-tile="{esc(t.page)}"><p class="lanstage-stat__label">{esc(t.title)}</p>'
        f'<p class="lanstage-stat__value">{esc(t.value)}</p>'
        f'<p class="lanstage-stat__label">{esc(t.line)}</p></a>'
    )


def tiles_section(tiles: list[Tile]) -> str:
    if not tiles:
        return ""
    return (
        '<section aria-labelledby="home-parts"><h2 class="lanstage-card__title" id="home-parts">'
        'The event <span class="lanstage-muted lanstage-small">a tile per part</span></h2>'
        f'<div class="lanstage-grid lanstage-grid--small">{"".join(map(_tile, tiles))}</div>'
        "</section>"
    )


def control_center_view(
    session: Session,
    event: Mapping[str, Any] | None,
    reads: Reads,
    incidents: list[Incident] | None,
    zones: Sequence[tuple[str, str]] | None,
    now: datetime,
    zone: str,
) -> str:
    if reads.items is not None:
        reads = replace(reads, items=readable(session, reads.items))
    tiles = tiles_for(session, reads, now, zone)
    _, upcoming = now_and_next(reads.items or [], now)
    band = (
        '<div class="lanstage-band">'
        + now_next_section(reads.items, now, zone)
        + needs_section(incidents, now, zone)
        + "</div>"
    )
    skip = {"home", "screen", *(t.page for t in tiles)}
    return (
        quick_actions(session, upcoming)
        + band
        + tiles_section(tiles)
        + (event_section(event) if event and any(session.has(r) for r in EVENT_RIGHTS) else "")
        + (screens_section(session, zones) if may_see_screens(session) else "")
        + pages_section(session, skip)
    )
