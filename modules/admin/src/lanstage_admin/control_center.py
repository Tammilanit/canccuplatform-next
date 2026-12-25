"""The organiser control center (#744; the admin control room brief, sheet 02, U1, L1, D1, E2):
`/admin/` for the owner and organisers, in the frame's order. The quick actions; now and next from
the run of show as one band; what needs you, ranked; a tile per part with its live status; then
Modules and Event basics side by side. Every part answers on its own: one that does not says so on
its tile and the rest of the page draws."""

from __future__ import annotations

from collections.abc import Collection, Mapping, Sequence
from dataclasses import dataclass, replace
from datetime import datetime
from typing import Any

from lanstage_kit.rights import Session
from lanstage_kit.ui import esc, icon

from .crew_desk import readable
from .home_needs import Need, needs_section
from .home_page import EVENT_RIGHTS, basics_card, modules_card, page_head, switched_off
from .ready_list import doors_line, go_live_button, go_live_question, ready_section
from .ready_reads import Readiness
from .tiles import Reads, Tile, _at, now_and_next, runs, tiles_for, when

# The rights that make someone an organiser here: the event's settings are theirs alone; crew
# presets never hold them (presets.py).
ORGANISER = "admin.settings.read"
NEXT_SHOWN = 2


def is_organiser(session: Session) -> bool:
    return session.has(ORGANISER)


@dataclass(frozen=True)
class Home:
    """What the control center draws besides the session: each part's read and the needs."""

    event: Mapping[str, Any] | None
    flags: Mapping[str, Any] | None
    reads: Reads
    needs: Sequence[Need] | None
    health: bool
    readiness: Readiness | None = None
    """Set while the event is a draft (#1599): "Before the doors open" and Go live."""
    ask: bool = False
    """Going live was asked with things left: the question shows above the list."""


def _action(
    href: str, ico: str, label: str, short: str, primary: bool = False, wide: bool = False
) -> str:
    """A quick action; a phone shows its short label, so the row fits 390 px (sheet 02, B), and
    leaves out a `wide` one, which the frame's phone row has no room for."""
    kind = "primary" if primary else "secondary"
    kind += " lanstage-quick__wide" if wide else ""
    words = (
        f'<span class="lanstage-quick__long">{label}</span>'
        f'<span class="lanstage-quick__short" aria-hidden="true">{short}</span>'
        if short != label
        else label
    )
    return (
        f'<a class="lanstage-button lanstage-button--{kind}" href="{esc(href)}"'
        f' aria-label="{esc(label)}">{icon(ico)}{words}</a>'
    )


def quick_actions(
    session: Session, upcoming: Sequence[Mapping[str, Any]], off: Collection[str] = ()
) -> str:
    """What organisers do most, each where it already lives; only those the person may do, and
    none of a part switched off for the event (#745)."""
    found = []
    moments = "moments" not in off
    if moments and session.has("moments.announce"):
        found.append(_action("/moments/announce", "megaphone", "Announce", "Announce", True))
    if session.has("agenda.items.write"):
        found.append(_action("/agenda/add", "plus", "Add to run of show", "Add"))
        if upcoming:
            href = f"/agenda/items/{upcoming[0]['id']}/delay"
            found.append(_action(href, "clock", "Delay next item", "Delay next"))
    if moments and session.has("moments.take"):
        found.append(_action("/moments/on-air", "monitor", "Fire a moment", "Fire"))
    if "pizza" not in off and session.has("pizza.order.manage"):
        found.append(_action("/pizza/crew", "food", "Open food orders", "Food", wide=True))
    if not found:
        return ""
    return f'<nav class="lanstage-quick" aria-label="Quick actions">{"".join(found)}</nav>'


def _span(item: Mapping[str, Any], now: datetime, zone: str) -> str:
    starts = when(str(item["starts_at"]), now, zone)
    ends = f"\u2013{when(str(item['ends_at']), now, zone)}" if item.get("ends_at") else ""
    late = int(item.get("delay_minutes") or 0)
    parts = (item.get("location"), starts + ends, f"{late:+d} min" if late else "")
    return " · ".join(str(p) for p in parts if p)


def _progress(item: Mapping[str, Any], now: datetime) -> str:
    starts, ends = _at(item, "starts_at"), _at(item, "ends_at")
    if starts is None or ends is None or ends <= starts:
        return ""
    done = round(100 * (now - starts) / (ends - starts))
    return (
        f'<progress class="lanstage-nownext__bar" max="100" value="{max(0, min(done, 100))}">'
        f"{done}%</progress>"
    )


def now_next_section(items: list[dict[str, Any]] | None, now: datetime, zone: str) -> str:
    """One band: what runs now with its progress, what runs beside it, and what comes next."""
    head = '<h2 class="lanstage-sr-only" id="home-now">Now and next</h2>'
    if items is None:
        return (
            f'<section class="lanstage-card lanstage-nownext" aria-labelledby="home-now">{head}'
            '<p class="lanstage-muted">The run of show didn&#x27;t answer. '
            '<a href="/agenda/">Open it to check →</a></p></section>'
        )
    current, _ = now_and_next(items, now)
    ahead = sorted(
        (i for i in items if runs(i) and (s := _at(i, "starts_at")) is not None and s > now),
        key=lambda i: (str(i["starts_at"]), str(i.get("id"))),
    )[:NEXT_SHOWN]
    if current:
        first, *beside = current
        now_html = (
            f'<p class="lanstage-nownext__title">{esc(first.get("title"))}</p>'
            f'<p class="lanstage-list__meta">{esc(_span(first, now, zone))}</p>'
            + _progress(first, now)
        )
    else:
        beside = []
        now_html = '<p class="lanstage-muted">Nothing running.</p>'
    also = "".join(
        f'<div><p class="lanstage-nownext__also">{esc(i.get("title"))}</p>'
        f'<p class="lanstage-list__meta">{esc(_span(i, now, zone))}</p></div>'
        for i in beside
    )
    nexts = (
        "".join(
            f'<li><time datetime="{esc(i["starts_at"])}">'
            f"{when(str(i['starts_at']), now, zone)}</time> {esc(i.get('title'))}</li>"
            for i in ahead
        )
        or '<li class="lanstage-muted">Nothing planned.</li>'
    )
    return (
        f'<section class="lanstage-card lanstage-nownext" aria-labelledby="home-now">{head}'
        f'<div class="lanstage-nownext__now"><p class="lanstage-overline">Now</p>{now_html}</div>'
        + (f'<div class="lanstage-nownext__beside">{also}</div>' if also else "")
        + '<div class="lanstage-nownext__next"><div class="lanstage-section-head">'
        '<p class="lanstage-overline">Next</p>'
        '<a class="lanstage-head-link" href="/agenda/">Run of show →</a></div>'
        f'<ul class="lanstage-nownext__list">{nexts}</ul></div></section>'
    )


def _tile(t: Tile) -> str:
    tone = t.tone or "plain"
    return (
        f'<a class="lanstage-card lanstage-tile" href="{esc(t.href)}" data-tile="{esc(t.page)}">'
        f'<span class="lanstage-tile__head">{esc(t.title)}'
        f'<span class="lanstage-dot lanstage-dot--{tone}" aria-hidden="true"></span></span>'
        f'<span class="lanstage-tile__value">{esc(t.value)}</span>'
        f'<span class="lanstage-tile__line">{esc(t.line)}{icon("right")}</span></a>'
    )


def tiles_section(tiles: list[Tile]) -> str:
    if not tiles:
        return ""
    return (
        '<section aria-labelledby="home-parts"><div class="lanstage-section-head">'
        '<h2 class="lanstage-card__title" id="home-parts">The event</h2>'
        '<span class="lanstage-muted lanstage-small">A tile per part that is on</span></div>'
        f'<div class="lanstage-grid lanstage-grid--small">{"".join(map(_tile, tiles))}</div>'
        "</section>"
    )


def _state(tiles: Sequence[Tile], needs: Sequence[Need] | None) -> str:
    """The frame's line at the title's end: the run of show's timing and the problems."""
    show = next((t for t in tiles if t.page == "agenda"), None)
    said = []
    if show is not None and show.tone == "ok":
        said.append("Everything on time")
    elif show is not None and show.tone == "late":
        said.append(f"Running {show.value} late")
    if needs is not None:
        n = len(needs)
        said.append(f"{n} problem{'' if n == 1 else 's'}" if n else "Nothing needs you")
    return f'<p class="lanstage-muted lanstage-small">{esc(" · ".join(said))}</p>' if said else ""


def control_center_head(session: Session, home: Home, now: datetime, zone: str) -> str:
    reads = home.reads
    if reads.items is not None:
        reads = replace(reads, items=readable(session, reads.items))
    tiles = tiles_for(session, reads, now, zone, switched_off(home.flags))
    state = _state(tiles, home.needs)
    if home.readiness is None:
        return page_head("Control center", state)
    doors = doors_line((home.event or {}).get("starts_at"), now)
    go = go_live_button(session)
    return page_head("Control center", f'<div class="lanstage-ready__head">{doors}{go}</div>')


def control_center_view(session: Session, home: Home, now: datetime, zone: str) -> str:
    reads = home.reads
    if reads.items is not None:
        reads = replace(reads, items=readable(session, reads.items))
    off = switched_off(home.flags)
    tiles = tiles_for(session, reads, now, zone, off)
    _, upcoming = now_and_next(reads.items or [], now)
    cards = [modules_card(home.flags)]
    if home.event and any(session.has(r) for r in EVENT_RIGHTS):
        cards.append(basics_card(home.event))
    ready = ""
    if home.readiness is not None:
        ask = go_live_question(session, home.readiness) if home.ask else ""
        ready = ask + ready_section(session, home.readiness)
    return (
        ready
        + quick_actions(session, upcoming, off)
        + now_next_section(reads.items, now, zone)
        + needs_section(home.needs, health=home.health)
        + tiles_section(tiles)
        + (f'<div class="lanstage-home-cards">{"".join(cards)}</div>' if cards else "")
    )
