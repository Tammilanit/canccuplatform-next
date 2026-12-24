"""What Schedule says (#1556; drawings sched-390, item-390 and sched-1280 of the App track's
plan): one list per day as the run of the show, with the day switch, the filters, a mark on what
runs now, delays with the old time and cancelled items struck through, a star on each row that can
be followed; and one item's card, which a PC shows beside the list. HTML only; schedule_page picks
the state and reads the agenda."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from typing import Any, Literal
from urllib.parse import quote, urlencode

from lanstage_kit import ui

from .engine import MINUS, parse_time

BASE = "/notify/schedule"
SIGN_IN = "/admin/sign-in"
JOIN = "/notify/join"
FOLLOWED = "followed"
# The star of the drawings, drawn rather than a glyph, which a theme's font may lack.
STAR = (
    '<svg class="lanstage-sched__glyph" viewBox="0 0 24 24" aria-hidden="true">'
    '<path d="M12 2.8l2.8 5.9 6.4.8-4.7 4.4 1.2 6.4L12 17.2l-5.7 3.1 1.2-6.4-4.7-4.4 6.4-.8z"/>'
    "</svg>"
)
TOLD = ("public", "attendees")
"""The visibilities the `schedule` topic's triggers tell about."""
Viewer = Literal["member", "guest", "outsider"]
"""`outsider`: signed in, and not a member of the event (access.is_member says no)."""


@dataclass(frozen=True)
class Seen:
    """Everything one visitor's page is drawn from."""

    items: list[dict[str, Any]]
    kinds: dict[str, str]
    zone: str
    now: datetime
    followed: frozenset[str]
    viewer: Viewer
    lead: int
    """The `schedule` topic's lead in minutes, which the follow's promise names."""
    readonly: bool = False
    """An archived event: nothing to follow any more."""


def _at(item: dict[str, Any], key: str) -> datetime | None:
    return parse_time(item.get(key))


def day_of(item: dict[str, Any], zone: str) -> str:
    return ui.local_time(item["starts_at"], zone).date().isoformat()


def days(items: list[dict[str, Any]], zone: str) -> list[str]:
    return sorted({day_of(i, zone) for i in items})


def pick_day(listed: list[str], wanted: str | None, today: str) -> str | None:
    """The asked day when it has items; else today, or the next day with items, or the last."""
    if not listed:
        return None
    if wanted in listed:
        return wanted
    return next((d for d in listed if d >= today), listed[-1])


def running(item: dict[str, Any], now: datetime) -> bool:
    start, end = _at(item, "starts_at"), _at(item, "ends_at")
    scheduled = item.get("status") == "scheduled"
    return scheduled and start is not None and end is not None and start <= now < end


def passed(item: dict[str, Any], now: datetime) -> bool:
    end = _at(item, "ends_at") or _at(item, "starts_at")
    return end is not None and end <= now


def followable(item: dict[str, Any], now: datetime) -> bool:
    """A star for what is still ahead: not started, not cancelled, and neither quiet hours nor a
    crew item, which the `schedule` topic never tells about (contracts/notify.md, Topics and
    sources)."""
    start = _at(item, "starts_at")
    return (
        item.get("status") == "scheduled"
        and item.get("kind") != "quiet_hours"
        and item.get("visibility") in TOLD
        and start is not None
        and start > now
    )


def _query(day: str | None, kind: str | None) -> str:
    q = {k: v for k, v in (("day", day), ("kind", kind)) if v}
    return f"?{urlencode(q)}" if q else ""


def item_path(item_id: str) -> str:
    return f"{BASE}/{quote(item_id, safe='')}"


def sign_in_to(path: str) -> str:
    return f"{SIGN_IN}?next={quote(path, safe='')}"


def _delay(item: dict[str, Any]) -> str:
    minutes = item.get("delay_minutes") or 0
    if not isinstance(minutes, int) or minutes == 0 or item.get("status") == "cancelled":
        return ""
    sign = "+" if minutes > 0 else MINUS
    return f'<span class="lanstage-badge lanstage-badge--late">{sign}{abs(minutes)} min</span>'


def _badges(item: dict[str, Any], now: datetime) -> str:
    if item.get("status") == "cancelled":
        return '<span class="lanstage-badge lanstage-badge--down lanstage-sched__cancelled">Cancelled</span>'  # noqa: E501
    if running(item, now):
        return '<span class="lanstage-badge lanstage-badge--primary lanstage-sched__now">Now</span>'
    return _delay(item)


def _line(item: dict[str, Any], seen: Seen) -> str:
    """Under the title: where, and until when for what runs (or a span such as quiet hours), and
    the time it was planned for when it moved."""
    parts = [str(item["location"])] if item.get("location") else []
    end = item.get("ends_at")
    if end and (running(item, seen.now) or item.get("kind") == "quiet_hours"):
        parts.append(f"until {ui.time_label(end, seen.zone)}")
    if item.get("delay_minutes") and item.get("status") != "cancelled":
        # A no-break space: on a phone "was" never ends a line apart from its time.
        parts.append(f"was\u00a0{ui.time_label(item['planned_starts_at'], seen.zone)}")
    text = " · ".join(parts)
    return text[:1].upper() + text[1:]


def star(item: dict[str, Any], seen: Seen, back: str, *, big: bool = False) -> str:
    """Follow or unfollow, as a form that works without the script; a guest is asked to sign in
    and comes back to the item, a signed-in outsider is sent to the item, which says to join."""
    if seen.readonly or not followable(item, seen.now):
        return ""
    title, path = str(item.get("title", "")), item_path(str(item["id"]))
    on = str(item["id"]) in seen.followed
    words = "Following" if on else "Follow"
    label = f"{'Unfollow' if on else 'Follow'} {title}"
    cls = "lanstage-sched__star" + (" lanstage-sched__star--on" if on else "")
    cls += " lanstage-sched__star--big" if big else ""
    inner = f"{STAR}<span>{words}</span>" if big else STAR
    if seen.viewer == "guest":
        href = sign_in_to(path)
        return f'<a class="{cls}" href="{ui.esc(href)}" aria-label="{ui.esc(label)}">{inner}</a>'
    if seen.viewer == "outsider":
        return f'<a class="{cls}" href="{ui.esc(path)}" aria-label="{ui.esc(label)}">{inner}</a>'
    return (
        f'<form class="lanstage-sched__follow" method="post" action="{ui.esc(path)}/follow">'
        f'<input type="hidden" name="follow" value="{"0" if on else "1"}">'
        f'<input type="hidden" name="back" value="{ui.esc(back)}">'
        f'<button class="{cls}" aria-pressed="{"true" if on else "false"}"'
        f' aria-label="{ui.esc(label)}">{inner}</button></form>'
    )


def _row(item: dict[str, Any], seen: Seen, back: str, selected: str | None) -> str:
    state = (
        " lanstage-sched__row--cancelled"
        if item.get("status") == "cancelled"
        else " lanstage-sched__row--now"
        if running(item, seen.now)
        else " lanstage-sched__row--done"
        if passed(item, seen.now)
        else ""
    )
    current = ' aria-current="true"' if item["id"] == selected else ""
    title = ui.esc(item.get("title", ""))
    line = _line(item, seen)
    return (
        f'<li class="lanstage-sched__row{state}"{current}>'
        f'<a class="lanstage-sched__open" href="{ui.esc(item_path(str(item["id"])))}">'
        f'<time class="lanstage-sched__time" datetime="{ui.esc(item["starts_at"])}">'
        f"{ui.time_label(item['starts_at'], seen.zone)}</time>"
        f'<span class="lanstage-sched__what"><span class="lanstage-sched__title">{title}</span>'
        + (f'<span class="lanstage-sched__line">{ui.esc(line)}</span>' if line else "")
        + f"</span>{_badges(item, seen.now)}</a>{star(item, seen, back)}</li>"
    )


def _day_label(day: str) -> tuple[str, str]:
    d = datetime.fromisoformat(day)
    return f"{d:%a}", str(d.day)


def _switch(listed: list[str], day: str, kind: str | None) -> str:
    links = []
    for d in listed:
        name, number = _day_label(d)
        current = ' aria-current="page"' if d == day else ""
        links.append(
            f'<a class="lanstage-sched__day" href="{BASE}{_query(d, kind)}"{current}>'
            f"<span>{name}</span> <span>{number}</span></a>"
        )
    return f'<nav class="lanstage-sched__days" aria-label="Days">{"".join(links)}</nav>'


def _filters(seen: Seen, day: str, kind: str | None) -> str:
    used = {str(i["kind"]) for i in seen.items if i.get("kind") and i.get("kind") != "quiet_hours"}
    named = sorted(((k, seen.kinds.get(k, k)) for k in used), key=lambda kn: kn[1].lower())
    # Followed right after All, as drawn: at the end it would sit outside a phone's view.
    mine = [(FOLLOWED, "Followed")] if seen.viewer == "member" else []
    chips: list[tuple[str | None, str]] = [(None, "All"), *mine, *named]
    out = []
    for key, label in chips:
        current = ' aria-current="page"' if key == kind else ""
        out.append(
            f'<a class="lanstage-chip" href="{BASE}{_query(day, key)}"{current}>{ui.esc(label)}</a>'
        )
    return (
        '<nav class="lanstage-chips lanstage-chips--scroll lanstage-sched__filters"'
        f' aria-label="Show">{"".join(out)}</nav>'
    )


def _empty(kind: str | None) -> str:
    if kind == FOLLOWED:
        text = "Tap the star on an item to follow it. We tell you before it starts."
        return ui.empty_state("bell", "Nothing followed on this day", text)
    if kind:
        return ui.empty_state("calendar", "Nothing of this kind on this day", "Try All.")
    return ui.empty_state("calendar", "Nothing on the schedule yet", "Look again later.")


def _shown(seen: Seen, day: str | None, kind: str | None) -> list[dict[str, Any]]:
    return [
        i
        for i in seen.items
        if day_of(i, seen.zone) == day
        and (
            kind is None
            or (kind == FOLLOWED and str(i["id"]) in seen.followed)
            or i.get("kind") == kind
        )
    ]


def schedule_list(seen: Seen, day: str | None, kind: str | None, selected: str | None) -> str:
    listed = days(seen.items, seen.zone)
    if day is None:
        return '<section class="lanstage-sched__list">' + _empty(None) + "</section>"
    back = f"{BASE}{_query(day, kind)}"
    shown = _shown(seen, day, kind)
    rows = "".join(_row(i, seen, back, selected) for i in shown)
    body = f'<ol class="lanstage-sched__rows">{rows}</ol>' if rows else _empty(kind)
    return (
        '<section class="lanstage-sched__list" aria-label="Schedule">'
        f'<div class="lanstage-sched__bar">{_switch(listed, day, kind)}'
        f"{_filters(seen, day, kind)}</div>{body}</section>"
    )


def _promise(item: dict[str, Any], seen: Seen) -> str:
    if seen.readonly or not followable(item, seen.now):
        return ""
    if seen.viewer == "guest":
        text = "Sign in to follow it: we tell you before it starts, and if it moves."
    elif seen.viewer == "outsider":
        return (
            '<p class="lanstage-muted">Following is for the event\'s members.</p>'
            f'<a class="lanstage-button lanstage-button--secondary" href="{JOIN}">'
            "Join the event</a>"
        )
    else:
        text = f"We tell you {seen.lead} minutes before it starts, and if it moves."
    return f'<p class="lanstage-sched__promise">{ui.esc(text)}</p>'


def _over(item: dict[str, Any], seen: Seen) -> str:
    """Why an item takes no star (E7): it was cancelled, or it is over."""
    if item.get("status") == "cancelled":
        return ui.notice("warn", "Cancelled", "This item will not happen.")
    if passed(item, seen.now):
        return ui.notice("info", "This item is over", "It has ended. See what is next.")
    return ""


def item_card(item: dict[str, Any], seen: Seen, back: str) -> str:
    where = [ui.day_label(item["starts_at"], seen.zone).rsplit(" ", 1)[0]]
    if item.get("location"):
        where.append(str(item["location"]))
    cancelled = item.get("status") == "cancelled"
    title_cls = "lanstage-sched__head" + (" lanstage-sched__head--cancelled" if cancelled else "")
    was = (
        f'<s class="lanstage-sched__was">{ui.time_label(item["planned_starts_at"], seen.zone)}</s>'
        if item.get("delay_minutes") and not cancelled
        else ""
    )
    times = (
        f'<p class="lanstage-sched__when"><time class="lanstage-sched__big"'
        f' datetime="{ui.esc(item["starts_at"])}">{ui.time_label(item["starts_at"], seen.zone)}'
        f"</time>{was}{_badges(item, seen.now)}</p>"
    )
    text = (
        f'<p class="lanstage-sched__desc">{ui.esc(item["description"])}</p>'
        if item.get("description")
        else ""
    )
    return (
        '<article class="lanstage-sched__card">'
        f'<p class="lanstage-overline">{ui.esc(" · ".join(where))}</p>'
        f'<h1 class="{title_cls}">{ui.esc(item.get("title", ""))}</h1>{times}{text}'
        f"{_over(item, seen)}{star(item, seen, back, big=True)}{_promise(item, seen)}</article>"
    )


def gone() -> str:
    """E7: an item that was removed, or that this visitor may not see, says so, never 404s bare."""
    return (
        '<article class="lanstage-sched__card">'
        + ui.empty_state(
            "calendar", "This item is not on the schedule", "It was removed, or it moved away."
        )
        + f'<a class="lanstage-button lanstage-button--secondary" href="{BASE}">'
        "See the schedule</a></article>"
    )


def page(seen: Seen, day: str | None, kind: str | None, item_id: str | None) -> str:
    """The list and, for an item's page, its card: a phone shows the card alone with a way back,
    a PC the two side by side. The list's own page shows the item that runs now, or the next one,
    beside the list on a PC."""
    found = next((i for i in seen.items if str(i["id"]) == item_id), None) if item_id else None
    if found is not None:
        day = day or day_of(found, seen.zone)
    today = ui.local_time(seen.now, seen.zone).date().isoformat()
    chosen = pick_day(days(seen.items, seen.zone), day, today)
    beside = found or _beside(seen, chosen, kind)
    back = f"{BASE}{_query(chosen, kind)}"
    if item_id is not None:
        card = item_card(found, seen, item_path(item_id)) if found is not None else gone()
        aside = (
            f'<a class="lanstage-sched__back" href="{ui.esc(back)}">'
            f"{ui.icon('left')}Schedule</a>{card}"
        )
        cls = "lanstage-sched lanstage-sched--item"
    else:
        aside = item_card(beside, seen, item_path(str(beside["id"]))) if beside else ""
        cls = "lanstage-sched"
    selected = str(beside["id"]) if beside is not None else None
    listing = schedule_list(seen, chosen, kind, selected)
    aside = f'<section class="lanstage-sched__aside">{aside}</section>'
    return f'<div class="{cls}">{listing}{aside}</div>'


def _beside(seen: Seen, day: str | None, kind: str | None) -> dict[str, Any] | None:
    on_day = [i for i in _shown(seen, day, kind) if i.get("status") == "scheduled"]
    now = [i for i in on_day if running(i, seen.now) and i.get("kind") != "quiet_hours"]
    # Not `followable`: a crew item the reader may see stands here too, only without a star.
    ahead = [
        i
        for i in on_day
        if i.get("kind") != "quiet_hours" and (start := _at(i, "starts_at")) and start > seen.now
    ]
    first = now or ahead
    return first[0] if first else None


def state(html: str) -> str:
    """A state in place of the schedule: closed, not open, off, or not loaded."""
    return (
        '<div class="lanstage-sched lanstage-sched--state">'
        f'<article class="lanstage-sched__card">{html}</article></div>'
    )


def down() -> str:
    again = f'<a class="lanstage-button lanstage-button--primary" href="{BASE}">Try again</a>'
    return state(
        ui.empty_state("alert", "Couldn't load the schedule", "Try again in a moment.", again)
    )


def off() -> str:
    return state(
        ui.empty_state("calendar", "No schedule here", "The run of show is not on at this event.")
    )
