"""The control center's tiles (#744; the admin control room brief, sheet 02, D1, E2): a tile per
part the person may open, each with one number and one line from that part's status read, in the
reader's words. A part that did not answer says "No answer" and how to check; it never hides the
others. Now and next come from the run of show, as the agenda's own now does (contracts/agenda.md,
Reading)."""

from __future__ import annotations

from collections.abc import Callable, Collection, Mapping
from dataclasses import dataclass
from datetime import datetime
from typing import Any

from lanstage_kit.access import parse_time
from lanstage_kit.rights import Session
from lanstage_kit.ui import local_time, menu_for

from .parts_api import Reads

__all__ = ["Reads", "Tile", "now_and_next", "tiles_for", "tone_of", "when"]

NO_ANSWER = "No answer"
# Items nobody runs: quiet hours are a rule for pushes, not a part of the show.
NOT_RUN = frozenset({"quiet_hours"})


@dataclass(frozen=True)
class Tile:
    page: str  # the menu item it leads to
    title: str
    href: str
    value: str
    line: str
    # The dot in the tile's corner (sheet 02): "ok" runs, "late" waits on someone, "down" is down,
    # "info" has news; "" is a part with nothing on.
    tone: str = ""


def when(value: str, now: datetime, zone: str) -> str:
    """ "18:30" today, "Sun 09:00" on another day, in the event's time zone."""
    at = local_time(value, zone)
    same_day = at.date() == local_time(now, zone).date()
    return f"{at:%H:%M}" if same_day else f"{at:%a %H:%M}"


def _at(item: Mapping[str, Any], key: str) -> datetime | None:
    value = item.get(key)
    return parse_time(value) if isinstance(value, str) else None


def runs(item: Mapping[str, Any]) -> bool:
    return item.get("status") == "scheduled" and item.get("kind") not in NOT_RUN


def running(item: Mapping[str, Any], now: datetime) -> bool:
    """Started and not ended; an item without an end is a moment in time and never runs."""
    starts, ends = _at(item, "starts_at"), _at(item, "ends_at")
    return starts is not None and ends is not None and starts <= now < ends


def now_and_next(
    items: list[dict[str, Any]], now: datetime
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """The items running now, and those with the earliest start after now (several when they
    start at once), each by start."""
    timed = sorted(
        ((s, str(i.get("id")), i) for i in items if runs(i) and (s := _at(i, "starts_at"))),
        key=lambda t: t[:2],
    )
    current = [i for _, _, i in timed if running(i, now)]
    ahead = [(s, i) for s, _, i in timed if s > now]
    upcoming = [i for s, i in ahead if s == ahead[0][0]] if ahead else []
    return current, upcoming


def left_today(items: list[dict[str, Any]], now: datetime, zone: str) -> list[dict[str, Any]]:
    today = local_time(now, zone).date()
    return [
        i
        for i in items
        if runs(i)
        and (s := _at(i, "starts_at")) is not None
        and s > now
        and local_time(s, zone).date() == today
    ]


Words = tuple[str, str, str]


def _run_of_show(items: list[dict[str, Any]], now: datetime, zone: str) -> Words:
    current, _ = now_and_next(items, now)
    left = left_today(items, now, zone)
    if not current and not left:
        today = local_time(now, zone).date()
        on_today = [
            i
            for i in items
            if runs(i) and (s := _at(i, "starts_at")) and local_time(s, zone).date() == today
        ]
        if not on_today:
            return "Nothing today", "add items to the run of show", ""
    late = max((int(i.get("delay_minutes") or 0) for i in [*current, *left]), default=0)
    plural = "" if len(left) == 1 else "s"
    if left:
        line = f"{len(left)} item{plural} left today"
    else:
        line = "last item running" if current else "the day is done"
    return (f"+{late} min", line, "late") if late > 0 else ("On time", line, "ok")


def _screen(s: Mapping[str, Any], now: datetime, zone: str) -> Words:
    devices, online = int(s.get("devices") or 0), int(s.get("online") or 0)
    if not devices:
        return "None", "no screen paired yet", ""
    off = devices - online
    if off:
        return f"{online} of {devices}", f"online · {off} offline", "down"
    return f"{online} of {devices}", "online", "ok"


def _food(s: Mapping[str, Any], now: datetime, zone: str) -> Words:
    count = int(s.get("open_orders") or 0)
    tone = "late" if s.get("not_called_in") else "ok"
    if not count:
        return "None open", "no food order is open", "late" if tone == "late" else ""
    closes = s.get("next_close_at")
    line = f"orders · close {when(closes, now, zone)}" if closes else "orders"
    return f"{count} open", line, tone


def _tournament(s: Mapping[str, Any], now: datetime, zone: str) -> Words:
    count = int(s.get("sessions_running") or 0)
    after = s.get("next_session_at")
    value = f"{count} running" if count else "None running"
    tone = "ok" if count else ""
    if after:
        return value, f"sessions · next at {when(after, now, zone)}", tone
    return value, "sessions now" if count else "no session planned", tone


def _moments(s: Mapping[str, Any], now: datetime, zone: str) -> Words:
    after = s.get("next_announcement_at")
    line = f"next announcement {when(after, now, zone)}" if after else "no announcement planned"
    on_air = int(s.get("on_air") or 0)
    return f"{on_air} on air", line, "info" if on_air else ""


def _notify(s: Mapping[str, Any], now: datetime, zone: str) -> Words:
    last = s.get("last_push_at")
    line = f"subscribed · {when(last, now, zone)}" if last else "subscribed · no push yet"
    count = int(s.get("push_subscriptions") or 0)
    return str(count), line, "ok" if count else ""


Worder = Callable[[Mapping[str, Any], datetime, str], Words]
# (menu item, title, status part, words) in the brief's order; the menu gives each its link.
STATUS_TILES: tuple[tuple[str, str, str, Worder], ...] = (
    ("screen", "Screens", "screen", _screen),
    ("food", "Food", "pizza", _food),
    ("tournament", "Tournament", "tournament", _tournament),
    ("announce", "Moments", "moments", _moments),
)

TONES: dict[str, Worder] = {part: w for _, _, part, w in STATUS_TILES} | {"notify": _notify}


def tone_of(part: str, reads: Reads, now: datetime, zone: str) -> str | None:
    """The dot of a part's tile from the same read, for the Modules card (#745); None for a part
    with no tile, or a read that did not answer or made no sense."""
    try:
        if part == "agenda":
            return None if reads.items is None else _run_of_show(reads.items, now, zone)[2]
        worder, found = TONES.get(part), reads.status.get(part)
        return None if worder is None or found is None else worder(found, now, zone)[2]
    except (ValueError, TypeError, AttributeError):
        return None


def tiles_for(
    session: Session, reads: Reads, now: datetime, zone: str, off: Collection[str] = ()
) -> list[Tile]:
    """A tile per part the person's menu holds, except the parts `off` names (modules switched
    off for the event: sheet 02, "parts switched off have no tile")."""
    pages = {i["id"]: i for g in menu_for(session) for i in g["items"]}

    def tile(page: str, title: str, said: Words | None, part: str = "") -> Tile | None:
        item = pages.get(page)
        if item is None or part in off:
            return None
        if said is None:
            return Tile(page, title, item["href"], NO_ANSWER, f"Open {title} to check", "down")
        return Tile(page, title, item["href"], *said)

    def status(part: str, worder: Worder) -> Words | None:
        found = reads.status.get(part)
        return None if found is None else _said(worder, found)

    def _said(worder: Callable[[Any, datetime, str], Words], found: Any) -> Words | None:
        # A part that breaks its own contract (a count that is no number, a time that is no
        # ISO time) answered nonsense: its tile says "No answer", the page still draws.
        try:
            return worder(found, now, zone)
        except (ValueError, TypeError, AttributeError):
            return None

    tiles = [tile(page, title, status(p, w), p) for page, title, p, w in STATUS_TILES]
    agenda = None if reads.items is None else _said(_run_of_show, reads.items)
    tiles.append(tile("agenda", "Run of show", agenda))
    found = reads.status.get("notify")
    here = found.get("checked_in") if found else None
    tiles.append(
        tile(
            "people",
            "People",
            None
            if not isinstance(here, int)
            else (f"{here} here", "checked in at the door", "ok" if here else ""),
            "notify",  # check-in's count comes with Notify's status read
        )
    )
    tiles.append(tile("notify", "Notifications", status("notify", _notify), "notify"))
    return [t for t in tiles if t is not None]
