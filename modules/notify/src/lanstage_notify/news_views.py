"""The bell page's HTML (#1558; drawings bell-390 and bell-1280 of the App track's plan): the news,
then what we tell you about as switches (U3 A), one line on the cap and quiet hours (U6 A), and for
somebody signed in the devices that get their alerts (D9 A) and Discord messages. The switches are
the browser's subscription's: static/alerts.js saves them, and without a subscription they wait,
switched off for input, until alerts are on."""

from __future__ import annotations

import itertools
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any
from urllib.parse import quote
from zoneinfo import ZoneInfo

from lanstage_kit import ui
from lanstage_kit.ui import esc

from . import alerts_views

PATH = "/notify/news"
OWN = "own"
# The page's words for the built-in topics, as the drawings put them; any other topic with an
# event-wide part (a custom one, a new module's) shows its own title and description.
WORDS = {
    "schedule": ("Schedule", "Delays, cancellations, starting soon"),
    "announcements": ("From the crew", "Announcements"),
    OWN: ("Your own things", "Your match, your pizza, what you follow"),
    "food": ("Food", "When a new order opens"),
    "tournament": ("Tournament", "When a sign-up opens"),
}
ICONS = {
    "schedule": "calendar",
    "announcements": "chat",
    "food": "food",
    "tournament": "flag",
    "game": "gamepad",
    "play": "gamepad",
    "crew_test": "megaphone",
}
MARKS = {"held": "Held: quiet hours", "capped": "Not pushed: limit", "skipped": "Not pushed"}
DEVICES = {"phone": "Phone", "pc": "Computer"}
_ids = itertools.count(1).__next__


@dataclass(frozen=True)
class Group:
    """One switch: a topic's event-wide part, or every personal part as Your own things."""

    key: str
    name: str
    text: str
    topics: tuple[str, ...]
    part: str
    push: bool
    dm: bool | None = None
    """The Discord choice, for somebody signed in where the event allows it there."""


@dataclass(frozen=True)
class Seen:
    news: list[Any]
    marks: dict[str, str]
    groups: list[Group]
    zone: str
    line: str
    event_name: str
    cap: int
    quiet: bool
    subscription: str | None = None
    signed_in: bool = False
    devices: list[Any] = field(default_factory=list)
    dm_fallback: bool | None = None


def _time(at: datetime, zone: str) -> str:
    return at.astimezone(ZoneInfo(zone)).strftime("%H:%M")


def _item(row: Any, mark: str | None, zone: str) -> str:
    at = row["created_at"]
    body = f'<span class="lanstage-news__body">{esc(row["body"])}</span>' if row["body"] else ""
    tag = f'<span class="lanstage-news__mark">{esc(mark)}</span>' if mark else ""
    inner = (
        f'{ui.icon(ICONS.get(row["topic"], "bell"))}<span class="lanstage-news__text">'
        f'<span class="lanstage-news__title">{esc(row["title"])}</span>{body}{tag}</span>'
        f'<span class="lanstage-news__when"><time datetime="{esc(at.isoformat())}">'
        f'{_time(at, zone)}</time><span class="lanstage-news__dot" hidden></span></span>'
    )
    url = row["url"]
    link = url is not None and url.startswith("/") and not url.startswith("//")
    shell = (
        f'<a class="lanstage-news__open" href="{esc(url)}">{inner}</a>'
        if link
        else f'<div class="lanstage-news__open">{inner}</div>'
    )
    return f'<li class="lanstage-news__item" data-at="{esc(at.isoformat())}">{shell}</li>'


def _feed(seen: Seen) -> str:
    rows = "".join(_item(r, seen.marks.get(r["id"]), seen.zone) for r in seen.news)
    empty = (
        ""
        if rows
        else '<p class="lanstage-news__empty">No news yet. What the crew and the schedule tell'
        " everyone shows here.</p>"
    )
    listed = f'<ul class="lanstage-news__rows" data-news>{rows}</ul>' if rows else ""
    return (
        '<section class="lanstage-news__feed" aria-labelledby="lanstage-news-feed">'
        '<h2 class="lanstage-news__head" id="lanstage-news-feed">News</h2>'
        f"{listed}{empty}</section>"
    )


def _switch(g: Group, channel: str, on: bool, *, disabled: bool, extra: str = "") -> str:
    fid = f"lanstage-news-{_ids()}"
    topics = f' data-topics="{esc(" ".join(g.topics))}"' if g.key == OWN else ""
    attrs = (" checked" if on else "") + (" disabled" if disabled else "")
    return (
        f'<li class="lanstage-news__switch"><label class="lanstage-news__label" for="{fid}">'
        f'<span class="lanstage-news__name">{esc(g.name)}</span>'
        f'<span class="lanstage-news__desc">{esc(g.text)}</span></label>{extra}'
        f'<input class="lanstage-switch" type="checkbox" role="switch" id="{fid}"'
        f' data-topic="{esc(g.key)}" data-part="{esc(g.part)}" data-channel="{channel}"'
        f"{topics}{attrs}></li>"
    )


def _sign_in() -> str:
    href = f"/admin/sign-in?next={quote(PATH, safe='')}"
    return f'<a class="lanstage-news__signin" href="{esc(href)}">Sign in</a>'


def _prefs(seen: Seen) -> str:
    rows = []
    for g in seen.groups:
        guest_own = g.key == OWN and not seen.signed_in
        rows.append(
            _switch(
                g,
                "push",
                g.push and not guest_own,
                disabled=seen.subscription is None or guest_own,
                extra=_sign_in() if guest_own else "",
            )
        )
    sub = f' data-subscription="{esc(seen.subscription)}"' if seen.subscription else ""
    card = alerts_views.card(
        "news",
        event_name=seen.event_name,
        cap=seen.cap,
        quiet=seen.quiet,
        signed_in=seen.signed_in,
        topics=words(seen.groups),
    )
    return (
        '<section class="lanstage-news__prefs" aria-labelledby="lanstage-news-prefs">'
        '<h2 class="lanstage-news__head" id="lanstage-news-prefs">What we tell you about</h2>'
        f'{card}<ul class="lanstage-news__rows" data-switches{sub}>{"".join(rows)}</ul>'
        f'<p class="lanstage-news__line">{esc(seen.line)}</p>'
        '<button class="lanstage-news__stop" type="button" data-alerts-stop hidden>'
        f"Turn off alerts on this device</button>{_devices(seen)}{_discord(seen)}"
        '<p class="lanstage-news__line"><a href="/notify/privacy#browser">What this browser has'
        " given us</a></p></section>"
    )


def _devices(seen: Seen) -> str:
    if not seen.signed_in or not seen.devices:
        return ""
    rows = []
    for d in seen.devices:
        here = d["id"] == seen.subscription
        name = DEVICES.get(d["device"] or "", "Device")
        since = d["created_at"].astimezone(ZoneInfo(seen.zone)).strftime("%-d %b")
        mine = " · This device" if here else ""
        action = f"{PATH}/devices/{quote(d['id'], safe='')}/remove"
        rows.append(
            f'<li class="lanstage-news__device" data-device="{esc(d["id"])}">'
            f"{ui.icon('monitor' if d['device'] == 'pc' else 'bell')}"
            f'<span class="lanstage-news__text"><span class="lanstage-news__title">{esc(name)}'
            f'</span><span class="lanstage-news__body">Since {esc(since)}{mine}</span></span>'
            f'<form method="post" action="{esc(action)}"><button class="lanstage-button'
            ' lanstage-button--secondary" type="submit">Remove</button></form></li>'
        )
    return (
        '<h2 class="lanstage-news__head">Devices that get your alerts</h2>'
        f'<ul class="lanstage-news__rows">{"".join(rows)}</ul>'
    )


def _discord(seen: Seen) -> str:
    groups = [g for g in seen.groups if g.dm is not None]
    if not seen.signed_in or not groups or seen.dm_fallback is None:
        return ""
    rows = [_switch(g, "discord_dm", bool(g.dm), disabled=False) for g in groups]
    fid = f"lanstage-news-{_ids()}"
    fallback = " checked" if seen.dm_fallback else ""
    rows.append(
        f'<li class="lanstage-news__switch"><label class="lanstage-news__label" for="{fid}">'
        '<span class="lanstage-news__name">When no device gets it</span>'
        '<span class="lanstage-news__desc">Your own alerts come as a message instead</span>'
        f'</label><input class="lanstage-switch" type="checkbox" role="switch" id="{fid}"'
        f" data-dm-fallback{fallback}></li>"
    )
    return (
        '<h2 class="lanstage-news__head">Discord messages</h2>'
        '<p class="lanstage-news__line">The event\'s Discord bot sends these to you too.</p>'
        f'<ul class="lanstage-news__rows" data-discord>{"".join(rows)}</ul>'
    )


def words(found: list[Group]) -> dict[str, str]:
    """Each topic's words on this page, by topic key: a personal-only topic's are Your own
    things'."""
    out: dict[str, str] = {}
    for g in found:
        for topic in g.topics:
            out.setdefault(topic, g.name)
    return out


def page(seen: Seen) -> str:
    return f'<div class="lanstage-news">{_feed(seen)}{_prefs(seen)}</div>'


def off() -> str:
    return ui.notice(
        "info",
        "Notifications are not on at this event",
        "The crew has switched them off. The schedule and the news on screens still work.",
    )


def line(cap: int, quiet: tuple[datetime, datetime] | None, zone: str) -> str:
    """How many can come, and when it is quiet (U6 A)."""
    text = f"At most {cap} an hour."
    if quiet is not None:
        start, end = (_time(t, zone) for t in quiet)
        text += f" From {start} to {end} only urgent ones come through."
    return text


def groups(found: dict[str, Any], prefs: dict[str, Any], dm: Any) -> list[Group]:
    """The switches in the drawings' order: Schedule, From the crew, Your own things, Food,
    Tournament, then any other topic with an event-wide part. `prefs` is the browser's switches
    per topic and part (subscriptions.switches); `dm(topic, part, default)` the person's Discord
    choice, or None for a guest."""
    out: list[Group] = []
    own: list[str] = []
    for key, v in found.items():
        if not v["config"]["enabled"]:
            continue
        parts = v["topic_type"]["parts"]
        if "personal" in parts:
            own.append(key)
        if "event" in parts:
            reg = v["topic_type"]
            name, text = WORDS.get(key, (reg["title"], reg.get("description", "")))
            push = bool(prefs.get(key, {}).get("event"))
            out.append(Group(key, name, text, (key,), "event", push, _dm(dm, v, key, "event")))
    if own:
        name, text = WORDS[OWN]
        push = any(prefs.get(k, {}).get("personal") for k in own)
        dms = [_dm(dm, found[k], k, "personal") for k in own]
        on = None if all(x is None for x in dms) else any(bool(x) for x in dms)
        out.append(Group(OWN, name, text, tuple(own), "personal", push, on))
    rank = {k: i for i, k in enumerate(WORDS)}
    return sorted(out, key=lambda g: rank.get(g.key, len(rank)))


def _dm(dm: Any, v: dict[str, Any], key: str, part: str) -> bool | None:
    if dm is None or "discord_dm" not in v["config"]["channels"]:
        return None
    p = v["topic_type"]["parts"][part]
    if "discord_dm" not in p["channels"]:
        return None
    result: bool = dm(key, part, bool(p["defaults"].get("discord_dm", False)))
    return result
