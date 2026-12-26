"""What Now says (#1557; drawings now-390, guest-390 and now-1280 of the App track's plan): one box
per thing that has something to say, in the plan's order on a phone (now.css) and in two columns
on a PC: what is on, next and the hot game in the first; your own things, the crew's message, the
pizza order and the venue beside them. HTML only; front_door reads and picks the state."""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any, Literal
from urllib.parse import quote

from lanstage_kit import ui

from . import front_door_views as door
from .engine import MINUS, parse_time
from .language import clock, day, say
from .schedule_views import STAR

Viewer = Literal["member", "guest", "outsider"]
"""`outsider`: signed in, and the membership seam (access.is_member) says no."""

# What the big screen's hero plays, in words (now.screen.<type>), by widget type; a view's own
# `title` wins.
SCREEN_WORDS = (
    "agenda_now", "countdown", "hot_game", "bracket", "leaderboard", "tournament_progress",
    "announcement", "food_status", "stats", "now_playing",
)  # fmt: skip
JOIN = "lanstage-button lanstage-button--primary lanstage-now__join"
# The progress bar's minute, which live.js moves from data-start and data-end. It is no part of
# the answer's tag: a tag that changed every minute would make every reread a new page, and
# the swap would close an opened Wi-Fi password.
MOVING = re.compile(r' value="\d+" aria-label="[^"]*"')


@dataclass(frozen=True)
class Seen:
    """Everything one visitor's Now is drawn from; None: that module is off or did not answer."""

    zone: str
    """The event's time zone."""
    now: datetime
    viewer: Viewer
    sign_in: str
    agenda: dict[str, Any] | None = None
    live: list[dict[str, Any]] | None = None
    orders: list[dict[str, Any]] | None = None
    surge: dict[str, Any] | None = None
    screen: dict[str, Any] | None = None
    wifi: list[dict[str, Any]] = field(default_factory=list)
    cards: list[dict[str, Any]] = field(default_factory=list)
    quiet_until: datetime | None = None


def _time(value: Any, seen: Seen) -> str:
    at = parse_time(value)
    if at is None:
        return ""
    when = clock(at, seen.zone)
    on = day(at, seen.zone)
    return when if on == day(seen.now, seen.zone) else f"{on} {when}"


def _clock(value: Any, seen: Seen) -> str:
    at = parse_time(value)
    return clock(at, seen.zone) if at else ""


def _line(*parts: Any) -> str:
    said = " · ".join(str(p) for p in parts if p)
    return f'<p class="lanstage-now__line">{ui.esc(said)}</p>' if said else ""


def _box(key: str, label: str, inner: str, extra: str = "") -> str:
    return (
        f'<section class="lanstage-now__box lanstage-now__box--{key}{extra}" data-box="{key}"'
        f' aria-label="{ui.esc(label)}">{inner}</section>'
    )


def open_order(orders: list[dict[str, Any]] | None) -> dict[str, Any] | None:
    """The open order that closes first; an order from an earlier event day is not offered."""
    open_ = [
        (closes, n, o)
        for n, o in enumerate(orders or [])
        if o.get("state") == "open"
        and not o.get("stale")
        and (closes := parse_time(o.get("closes_at"))) is not None
    ]
    return min(open_, key=lambda t: (t[0], t[1]))[2] if open_ else None


def by_time(cards: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Cards in time order; one without a time goes last, keeping its module's order."""

    def key(t: tuple[int, dict[str, Any]]) -> tuple[bool, float, int]:
        at = parse_time(t[1].get("at"))
        return (at is None, at.timestamp() if at else 0.0, t[0])

    return [c for _, c in sorted(enumerate(cards), key=key)]


def states(seen: Seen) -> dict[str, str]:
    """The words beside More's entries (more-390), from the same reads as the boxes."""
    out = {"organiser": say("now.state.organiser")}
    if open_order(seen.orders) is not None:
        out["food"] = say("now.state.food")
    match = next((c for c in seen.cards if str(c.get("key", "")).startswith("match:")), None)
    if match is not None and _time(match.get("at"), seen):
        out["play"] = say("now.state.play", time=_time(match.get("at"), seen))
    return out


def for_you(seen: Seen) -> str:
    if seen.viewer != "member" or not seen.cards:
        return ""
    rows = []
    for c in seen.cards[:4]:
        inner = (
            f'<span class="lanstage-now__time">{ui.esc(_time(c.get("at"), seen))}</span>'
            f'<span class="lanstage-now__what"><b class="lanstage-now__name">'
            f"{ui.esc(c.get('title'))}</b>{_line(c.get('text'))}</span>"
        )
        url = c.get("url")
        ok = isinstance(url, str) and url.startswith("/") and not url.startswith("//")
        rows.append(
            f'<a class="lanstage-now__row" href="{ui.esc(url)}">{inner}</a>'
            if ok
            else f'<div class="lanstage-now__row">{inner}</div>'
        )
    head = f'<p class="lanstage-overline">{ui.esc(say("now.for_you"))}</p>'
    return _box("for-you", say("now.for_you"), head + "".join(rows), " lanstage-now__box--mine")


def now_box(seen: Seen) -> str:
    current = (seen.agenda or {}).get("current") or []
    if not current:
        return ""
    item = current[0]
    place = ((seen.screen or {}).get("zone") or {}).get("name")
    head = say("now.now") + " · " + str(place) if place else say("now.now")
    end, start = parse_time(item.get("ends_at")), parse_time(item.get("starts_at"))
    until = say("now.until", time=clock(end, seen.zone)) if end else ""
    bar = ""
    if start is not None and end is not None and end > start:
        span = round((end - start).total_seconds() / 60)
        done = max(0, min(span, round((seen.now - start).total_seconds() / 60)))
        bar = (
            f'<progress class="lanstage-now__progress" max="{span}" value="{done}"'
            f' aria-label="{ui.esc(say("now.minutes", done=done, span=span))}"'
            f' data-label="{ui.esc(say("now.minutes", done="{done}", span="{span}"))}"'
            f' data-start="{start.isoformat()}" data-end="{end.isoformat()}"></progress>'
        )
    inner = (
        f'<p class="lanstage-overline">{ui.esc(head)}</p>'
        f'<h2 class="lanstage-now__title">{ui.esc(item.get("title"))}</h2>'
        f"{_line(item.get('location'), until)}{bar}"
    )
    return _box("now", say("now.now"), inner)


def next_box(seen: Seen) -> str:
    upcoming = (seen.agenda or {}).get("next") or []
    if not upcoming:
        return ""
    item = upcoming[0]
    late = item.get("delay_minutes") or 0
    was = (
        say("now.was", time=_clock(item.get("planned_starts_at"), seen))
        if late and parse_time(item.get("planned_starts_at"))
        else ""
    )
    sign = "+" if late > 0 else MINUS
    badge = (
        f'<span class="lanstage-badge lanstage-badge--late">{sign}{abs(late)} min</span>'
        if late
        else ""
    )
    inner = (
        f'<p class="lanstage-overline">{ui.esc(say("now.next"))}</p><div class="lanstage-now__row">'
        f'<span class="lanstage-now__time">{ui.esc(_time(item.get("starts_at"), seen))}</span>'
        f'<span class="lanstage-now__what"><b class="lanstage-now__name">'
        f"{ui.esc(item.get('title'))}</b>{_line(item.get('location'), was)}</span>{badge}</div>"
    )
    return _box("next", say("now.next"), inner)


def message(seen: Seen) -> str:
    """The crew's latest message: the newest live announcement but an urgent one, which is
    pinned on top (Moments lists them newest first)."""
    latest = next((a for a in seen.live or [] if a.get("level") in ("important", "info")), None)
    if latest is None:
        return ""
    inner = (
        f'{ui.icon("chat")}<div class="lanstage-now__what"><b class="lanstage-now__name">'
        f"{ui.esc(latest.get('title'))}</b>"
        f"{_line(say('now.from_crew'), _time(latest.get('sent_at'), seen))}</div>"
    )
    row = f'<div class="lanstage-now__row">{inner}</div>'
    return _box("message", say("now.from_crew"), row)


def pizza(seen: Seen) -> str:
    order = open_order(seen.orders)
    if order is None:
        return ""
    people = order.get("people_count") or 0
    who = say("now.pizza_people", n=people) if people else ""
    href = f"/pizza/orders/{quote(str(order.get('id')), safe='')}"
    inner = (
        f'{ui.icon("food")}<div class="lanstage-now__what"><b class="lanstage-now__name">'
        f"{ui.esc(say('now.pizza_open'))}</b>"
        f"{_line(say('now.pizza_closes', time=_clock(order['closes_at'], seen)), who)}</div>"
        f'<a class="{JOIN}" href="{ui.esc(href)}">{ui.esc(say("now.pizza_join"))}</a>'
    )
    row = f'<div class="lanstage-now__row">{inner}</div>'
    return _box("pizza", say("now.pizza"), row)


def hot(seen: Seen) -> str:
    game = (seen.surge or {}).get("game") or {}
    name, game_id = game.get("name"), game.get("id")
    if not isinstance(name, str) or not isinstance(game_id, str):
        return ""
    href = f"/games/{quote(game_id, safe='')}"
    cover = game.get("cover_url")
    art = (
        f'<img class="lanstage-now__art" src="{ui.esc(cover)}" alt="" loading="lazy">'
        if isinstance(cover, str) and cover.startswith("/") and not cover.startswith("//")
        else ""
    )
    players = (seen.surge or {}).get("players")
    count = f'<b class="lanstage-now__big">{int(players)}</b>' if isinstance(players, int) else ""
    inner = (
        f'{art}<span class="lanstage-badge lanstage-now__hotmark">{ui.esc(say("now.hot"))}</span>'
        f'<div class="lanstage-now__hotline">{count}<div class="lanstage-now__what">'
        f'<a class="lanstage-now__game" href="{ui.esc(href)}">{ui.esc(name)}</a>'
        f'<p class="lanstage-now__line">{ui.esc(say("now.hot_playing"))}</p></div>'
        f'<a class="lanstage-now__star" href="{ui.esc(href)}"'
        f' aria-label="{ui.esc(say("now.hot_follow", game=name))}">{STAR}</a></div>'
    )
    return _box("hot", say("now.hot"), inner, " lanstage-now__hot")


def _wifi(seen: Seen) -> str:
    network = next((w for w in seen.wifi if isinstance(w.get("ssid"), str)), None)
    if network is None:
        return ""
    password = network.get("password")
    # The tenants module stores every network with its password field, null when there is none,
    # and a guest's venue info lists its public networks whole: saying there is none to everyone
    # tells a guest nothing their own answer does not.
    if not password:
        word = _line(say("now.wifi_open"))
    elif seen.viewer == "guest":
        word = (
            f'<a class="lanstage-now__line" href="{ui.esc(seen.sign_in)}">'
            f"{ui.esc(say('now.wifi_sign_in'))}</a>"
        )
    elif seen.viewer == "outsider":
        word = _line(say("now.wifi_members"))
    else:
        word = (
            '<details class="lanstage-now__reveal">'
            f"<summary>{ui.esc(say('now.wifi_show'))}</summary>"
            f"<code>{ui.esc(password)}</code></details>"
        )
    return (
        f'<div class="lanstage-now__row">{ui.icon("wifi")}<div class="lanstage-now__what">'
        f'<b class="lanstage-now__name">{ui.esc(network["ssid"])}</b>{word}</div></div>'
    )


def screen_line(screen: dict[str, Any] | None) -> str | None:
    """What the zone's hero plays in its turn now: a claim, else the first of its turn."""
    if screen is None:
        return None
    regions = [r for r in screen.get("regions") or [] if isinstance(r, dict)]
    hero = next((r for r in regions if r.get("role") == "hero"), None)
    if hero is None:
        return None
    claim = hero.get("claim")
    if isinstance(claim, dict):
        word = _say(claim.get("content"), claim.get("template"))
        if word:
            return word
    widgets = hero.get("widgets") or []
    for i in hero.get("order") or range(len(widgets)):
        w = widgets[i] if isinstance(i, int) and 0 <= i < len(widgets) else None
        if isinstance(w, dict) and not (w.get("view") or {}).get("empty"):
            word = _say(w.get("view"), w.get("widget"))
            if word:
                return word
    return None


# The Screen's own English titles (modules/screen's compose): until the screens speak Finnish,
# a reader of another language reads Notify's word for them; a title the crew gave stays (#1604).
SCREEN_TITLES = {"food_status": "Food", "agenda_now": "Now and next"}
# Food's moments, as the hero's claim: their content is the food box's view or Moments' own stage
# title ("On the way"), never a crew's words, so they read as Notify's word for Food (#1604).
PLATFORM_ONLY = {"pizza_placed": "food_status"}


def _say(view: Any, kind: Any) -> str | None:
    if kind in PLATFORM_ONLY:
        return say(f"now.screen.{PLATFORM_ONLY[kind]}")
    title = view.get("title") if isinstance(view, dict) else None
    if isinstance(title, str) and title and SCREEN_TITLES.get(str(kind)) != title:
        return title
    return say(f"now.screen.{kind}") if kind in SCREEN_WORDS else None


def venue(seen: Seen) -> str:
    rows = _wifi(seen)
    what = screen_line(seen.screen)
    if what is not None:
        place = ((seen.screen or {}).get("zone") or {}).get("name")
        rows += (
            f'<div class="lanstage-now__row">{ui.icon("monitor")}<div class="lanstage-now__what">'
            f'<b class="lanstage-now__name">{ui.esc(say("now.big_screen"))}</b>'
            f"{_line(place, what)}</div></div>"
        )
    return _box("venue", say("now.venue"), rows) if rows else ""


def quiet(seen: Seen) -> str:
    if seen.quiet_until is None:
        return ""
    inner = (
        f'<div class="lanstage-now__row">{ui.icon("moon")}<div class="lanstage-now__what">'
        f'<b class="lanstage-now__name">'
        f"{ui.esc(say('now.quiet_until', time=clock(seen.quiet_until, seen.zone)))}</b>"
        + _line(say("now.quiet_text"))
        + "</div></div>"
    )
    return _box("quiet", say("now.quiet"), inner)


def empty() -> str:
    inner = f'<b class="lanstage-now__name">{ui.esc(say("now.empty"))}</b>' + _line(
        say("now.empty_text")
    )
    return _box("empty", say("now.now"), inner)


def unmoving(drawn: str) -> str:
    """The answer as its tag sees it: without the minute that only time moves."""
    return MOVING.sub("", drawn)


def page(seen: Seen, ask: str = "") -> str:
    """The urgent banner and the night's box on top, then the card that asks for alerts (`ask`,
    drawing ask-390), then the two columns."""
    main = now_box(seen) + next_box(seen) + hot(seen)
    side = for_you(seen) + message(seen) + pizza(seen) + venue(seen)
    top = door.urgent(seen.live or []) + quiet(seen) + ask
    if not main and not side:
        return top + empty()
    return (
        f'{top}<div class="lanstage-now__cols"><div class="lanstage-now__main">{main}</div>'
        f'<div class="lanstage-now__side">{side}</div></div>'
    )


def ended() -> str:
    return _box("ended", say("now.ended"), door.ended())
