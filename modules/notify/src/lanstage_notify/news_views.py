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

from . import alerts_views, inbox
from .language import clock, lang, say

PATH = "/notify/news"
OWN = "own"
# The page's words for the built-in topics, as the drawings put them; any other topic with an
# event-wide part (a custom one, a new module's) shows its own title and description.
WORDS = ("schedule", "announcements", OWN, "food", "tournament", "finals")
"""Their names and lines are news.topic.<key> and news.topic.<key>_text."""
ICONS = {
    "schedule": "calendar",
    "announcements": "chat",
    "food": "food",
    "tournament": "flag",
    "finals": "flag",
    "game": "gamepad",
    "play": "gamepad",
    "crew_test": "megaphone",
}
MARKS = ("held", "capped", "skipped")
"""Why a notification was not pushed: news.mark.<status>."""
DEVICES = ("phone", "pc")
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
    return clock(at, zone)


def topic_words(key: str) -> tuple[str, str]:
    """A built-in topic's name and line on this page, as the drawings put them."""
    return say(f"news.topic.{key}"), say(f"news.topic.{key}_text")


def _item(row: Any, mark: str | None, zone: str) -> str:
    at = row["created_at"]
    title, said = inbox.words(row, lang())
    body = f'<span class="lanstage-news__body">{esc(said)}</span>' if said else ""
    tag = f'<span class="lanstage-news__mark">{esc(mark)}</span>' if mark else ""
    inner = (
        f'{ui.icon(ICONS.get(row["topic"], "bell"))}<span class="lanstage-news__text">'
        f'<span class="lanstage-news__title">{esc(title)}</span>{body}{tag}</span>'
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
    empty = "" if rows else f'<p class="lanstage-news__empty">{esc(say("news.empty"))}</p>'
    listed = f'<ul class="lanstage-news__rows" data-news>{rows}</ul>' if rows else ""
    return (
        '<section class="lanstage-news__feed" aria-labelledby="lanstage-news-feed">'
        f'<h2 class="lanstage-news__head" id="lanstage-news-feed">{esc(say("news.title"))}</h2>'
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
    return f'<a class="lanstage-news__signin" href="{esc(href)}">{esc(say("door.sign_in"))}</a>'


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
        '<h2 class="lanstage-news__head" id="lanstage-news-prefs">'
        f"{esc(say('news.prefs'))}</h2>"
        f'{card}<ul class="lanstage-news__rows" data-switches{sub}>{"".join(rows)}</ul>'
        f'<p class="lanstage-news__line">{esc(seen.line)}</p>'
        '<button class="lanstage-news__stop" type="button" data-alerts-stop hidden>'
        f"{esc(say('news.stop'))}</button>{_devices(seen)}{_discord(seen)}"
        '<p class="lanstage-news__line"><a href="/notify/privacy#browser">'
        f"{esc(say('news.browser_privacy'))}</a></p></section>"
    )


def _devices(seen: Seen) -> str:
    if not seen.signed_in or not seen.devices:
        return ""
    rows = []
    for d in seen.devices:
        here = d["id"] == seen.subscription
        kind = d["device"] if d["device"] in DEVICES else "other"
        name = say(f"news.device.{kind}")
        at = d["created_at"].astimezone(ZoneInfo(seen.zone))
        since = f"{at.day}.{at.month}." if lang() == "fi" else at.strftime("%-d %b")
        mine = " · " + say("news.this_device") if here else ""
        action = f"{PATH}/devices/{quote(d['id'], safe='')}/remove"
        rows.append(
            f'<li class="lanstage-news__device" data-device="{esc(d["id"])}">'
            f"{ui.icon('monitor' if d['device'] == 'pc' else 'bell')}"
            f'<span class="lanstage-news__text"><span class="lanstage-news__title">{esc(name)}'
            f'</span><span class="lanstage-news__body">{esc(say("news.since", day=since))}'
            f"{esc(mine)}</span></span>"
            f'<form method="post" action="{esc(action)}"><button class="lanstage-button'
            f' lanstage-button--secondary" type="submit">{esc(say("news.remove"))}</button>'
            "</form></li>"
        )
    return (
        f'<h2 class="lanstage-news__head">{esc(say("news.devices"))}</h2>'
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
        f'<span class="lanstage-news__name">{esc(say("news.fallback"))}</span>'
        f'<span class="lanstage-news__desc">{esc(say("news.fallback_text"))}</span>'
        f'</label><input class="lanstage-switch" type="checkbox" role="switch" id="{fid}"'
        f" data-dm-fallback{fallback}></li>"
    )
    return (
        f'<h2 class="lanstage-news__head">{esc(say("news.discord"))}</h2>'
        f'<p class="lanstage-news__line">{esc(say("news.discord_text"))}</p>'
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
        say("news.off"),
        say("news.off_text"),
    )


def line(cap: int, quiet: tuple[datetime, datetime] | None, zone: str) -> str:
    """How many can come, and when it is quiet (U6 A)."""
    text = say("news.cap", n=cap)
    if quiet is not None:
        start, end = (_time(t, zone) for t in quiet)
        text += " " + say("news.quiet", start=start, end=end)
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
            name, text = (
                topic_words(key) if key in WORDS else (reg["title"], reg.get("description", ""))
            )
            push = bool(prefs.get(key, {}).get("event"))
            out.append(Group(key, name, text, (key,), "event", push, _dm(dm, v, key, "event")))
    if own:
        name, text = topic_words(OWN)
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
