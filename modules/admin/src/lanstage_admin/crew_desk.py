"""The crew desk (#744; the admin control room brief, sheet 03, U2, U3, L2): today's run of show
down the page with a now line, what needs you above it, and on each item the live controls its
kind and the person's rights allow.

A control opens the page where that action already lives, with its own confirm: a delay chip the
agenda's delay confirm (move the later items too, tell people), a tournament session the
tournament's crew page, a moment's item the moments' On air. The desk adds no second way to change
anything, so each part's rules and audit stay its own.

A module's crew (rights in some parts, none on the run of show itself) see the items of their
parts only, with a link to each part's page; everyone else sees every item they may read.
"""

from __future__ import annotations

from collections.abc import Mapping
from datetime import datetime
from typing import Any

from lanstage_kit.rights import Session
from lanstage_kit.ui import esc, icon, local_time, menu_for, notice, status_chip

from .alert_rules import Incident
from .home_needs import needs_section
from .tiles import _at, runs

AGENDA = "/agenda"
DELAY_CHIPS = (5, 15, 30)
BUTTON = "lanstage-button lanstage-button--secondary"
# A module's crew: the menu item that is their part, and how an item of the run of show belongs
# to it (contracts/agenda.md, Items: `links`, `managed_by`). Food and the screens have no items.
PARTS: dict[str, tuple[str, str]] = {
    "tournament": ("tournament", "Tournament"),
    "moments": ("announce", "Moments"),
    "food": ("food", "Food"),
    "screen": ("screen", "Screens"),
}
PART_RIGHTS: dict[str, tuple[str, ...]] = {
    "tournament": ("tournament.crew.manage", "tournament.settings.write"),
    "moments": ("moments.take", "moments.announce"),
    "food": ("pizza.order.manage", "pizza.menu.write", "pizza.record.read"),
    "screen": ("screen.devices.write", "screen.devices.read"),
}
# An item's own part, with the page crew run it from and the right that page needs.
OWN_ACTIONS: dict[str, tuple[str, str, str]] = {
    "tournament": ("/tournament/crew", "Open in Tournament", "tournament.crew.manage"),
    "moments": ("/moments/on-air", "Open On air", "moments.take"),
}
RUN_OF_SHOW_RIGHTS = ("agenda.items.write", "agenda.crew.read")


def part_of(item: Mapping[str, Any]) -> str | None:
    links = item.get("links") or {}
    if item.get("managed_by") == "tournament" or links.get("tournament_session_id"):
        return "tournament"
    if links.get("tournament_id"):
        return "tournament"
    if links.get("moment_id"):
        return "moments"
    return None


def desk_parts(session: Session) -> list[str] | None:
    """The parts a module's crew crew; None for crew of the whole run of show (and organisers),
    and for crew of no part (on duty), who see the run of show they may read."""
    if any(session.has(r) for r in RUN_OF_SHOW_RIGHTS):
        return None
    parts = [p for p, rights in PART_RIGHTS.items() if any(session.has(r) for r in rights)]
    return parts or None


def readable(session: Session, items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """The items the agenda lets this person see: `crew` ones need `agenda.crew.read`
    (contracts/agenda.md, For modules: the caller filters by `visibility`)."""
    if session.has("agenda.crew.read"):
        return items
    return [i for i in items if i.get("visibility") != "crew"]


def _today(items: list[dict[str, Any]], now: datetime, zone: str) -> list[dict[str, Any]]:
    day = local_time(now, zone).date()

    def on_day(item: Mapping[str, Any]) -> bool:
        starts, ends = _at(item, "starts_at"), _at(item, "ends_at")
        if starts is None:
            return False
        first, last = local_time(starts, zone).date(), local_time(ends or starts, zone).date()
        return first <= day <= last

    found = [i for i in items if runs(i) and on_day(i)]
    return sorted(found, key=lambda i: (str(i.get("starts_at")), str(i.get("id"))))


def _state(item: Mapping[str, Any], now: datetime) -> str:
    starts, ends = _at(item, "starts_at"), _at(item, "ends_at")
    assert starts is not None
    if starts > now:
        return "next"
    if ends is not None and now < ends:
        return "now"
    return "done"


def _controls(session: Session, item: Mapping[str, Any], state: str) -> str:
    links = []
    # The agenda refuses a delay to a started item without an end (409 item_started), and a done
    # item has nothing left to move.
    if session.has("agenda.items.write") and state != "done":
        base = f"{AGENDA}/items/{esc(item['id'])}/delay?minutes="
        links += [
            f'<a class="{BUTTON}" href="{base}{m}"'
            f' aria-label="Delay {esc(item.get("title"))} by {m} minutes">+{m}</a>'
            for m in DELAY_CHIPS
        ]
    own = OWN_ACTIONS.get(part_of(item) or "")
    if own and session.has(own[2]):
        href, label, _ = own
        links.append(f'<a class="{BUTTON}" href="{href}">{label}</a>')
    return f'<span class="lanstage-desk__controls">{"".join(links)}</span>' if links else ""


def _row(session: Session, item: Mapping[str, Any], now: datetime, zone: str) -> str:
    state = _state(item, now)
    starts, ends = _at(item, "starts_at"), _at(item, "ends_at")
    assert starts is not None
    until = f"<small>\u2013{local_time(ends, zone):%H:%M}</small>" if ends else ""
    chips = []
    if state == "now":
        chips.append(status_chip("primary", "Now", "Running now."))
    elif state == "done":
        chips.append(status_chip("plain", "Done", "Over for today."))
    delay = int(item.get("delay_minutes") or 0)
    if delay:
        chips.append(status_chip("late", f"{delay:+d} min", "Moved from its planned time."))
    meta = " · ".join(esc(v) for v in (item.get("location"),) if v)
    return (
        f'<li class="lanstage-desk__item lanstage-list__row lanstage-desk__item--{state}"'
        f' data-item="{esc(item["id"])}">'
        f'<span class="lanstage-desk__time"><time datetime="{esc(item["starts_at"])}">'
        f"{local_time(starts, zone):%H:%M}</time>{until}</span>"
        '<span class="lanstage-list__main">'
        f'<p class="lanstage-list__title">{esc(item.get("title"))}</p>'
        f'<p class="lanstage-list__meta">{" ".join(chips)}{" " if chips and meta else ""}'
        f"{meta}</p></span>{_controls(session, item, state)}</li>"
    )


def _now_line(now: datetime, zone: str) -> str:
    at = local_time(now, zone)
    return (
        f'<li class="lanstage-desk__now"><time datetime="{at.isoformat()}">{at:%H:%M}</time>'
        "<span>now</span></li>"
    )


def _part_links(session: Session, parts: list[str]) -> str:
    pages = {i["id"]: i for g in menu_for(session) for i in g["items"]}
    rows = [
        f'<a class="lanstage-list__row" href="{esc(pages[page]["href"])}">'
        f'<span class="lanstage-list__icon">{icon(pages[page]["icon"])}</span>'
        f'<span class="lanstage-list__main"><p class="lanstage-list__title">{esc(name)}</p>'
        f'<p class="lanstage-list__meta">Your part&#x27;s own page.</p></span>'
        f'<span class="lanstage-list__end">{icon("right")}</span></a>'
        for page, name in (PARTS[p] for p in parts)
        if page in pages
    ]
    if not rows:
        return ""
    return (
        '<section aria-labelledby="desk-parts"><h2 class="lanstage-card__title" id="desk-parts">'
        f'Your part</h2><div class="lanstage-card lanstage-card--flush"><div class="lanstage-list">'
        f"{''.join(rows)}</div></div></section>"
    )


def day_section(
    session: Session, items: list[dict[str, Any]] | None, now: datetime, zone: str
) -> str:
    head = (
        '<h2 class="lanstage-card__title" id="desk-today">Today '
        f'<span class="lanstage-muted lanstage-small">{local_time(now, zone):%a %-d %b}</span></h2>'
    )
    if items is None:
        body = notice(
            "warn",
            "The run of show didn't answer.",
            "Open it to check.",
            f'<a class="{BUTTON}" href="{AGENDA}/">Run of show</a>',
        )
        return f'<section aria-labelledby="desk-today">{head}{body}</section>'
    items = readable(session, items)
    parts = desk_parts(session)
    today = _today(items, now, zone)
    if parts is not None:
        today = [i for i in today if part_of(i) in parts]
    if not today:
        names = " or ".join(PARTS[p][1] for p in parts or ())
        said = (
            f"None of today's items are {names}'s."
            if parts
            else "Nothing on the run of show today."
        )
        return f'<section aria-labelledby="desk-today">{head}{notice("info", said)}</section>'
    rows: list[str] = []
    drawn = False
    for item in today:
        starts = _at(item, "starts_at")
        if not drawn and starts is not None and starts > now:
            rows.append(_now_line(now, zone))
            drawn = True
        rows.append(_row(session, item, now, zone))
    if not drawn:
        rows.append(_now_line(now, zone))
    hint = (
        '<p class="lanstage-muted lanstage-small">A delay moves the later items too if you say so;'
        " attendees see the new times.</p>"
        if session.has("agenda.items.write")
        else ""
    )
    return (
        f'<section aria-labelledby="desk-today">{head}{hint}<div class="lanstage-card '
        f'lanstage-card--flush"><ol class="lanstage-list lanstage-desk">{"".join(rows)}</ol>'
        "</div></section>"
    )


def desk_view(
    session: Session,
    items: list[dict[str, Any]] | None,
    incidents: list[Incident] | None,
    now: datetime,
    zone: str,
) -> str:
    """Needs you first, so it leads on a phone too; then the person's parts, then today."""
    parts = desk_parts(session)
    return (
        needs_section(incidents, now, zone)
        + (_part_links(session, parts) if parts else "")
        + day_section(session, items, now, zone)
    )
