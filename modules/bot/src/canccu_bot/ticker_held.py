"""What stands in the ticker's place (#899; contracts/screen.md, Ticker, `held`): `/ticker` says the
person's line shows after an announcement that holds the ticker, and on which zones when it is not
all of them, never "on every screen" while it is not shown."""

from __future__ import annotations

from datetime import datetime
from typing import Any

from .clock import hhmm
from .framework import Context
from .texts import pick

SAY: dict[str, dict[str, str]] = {
    "held": {
        "en": "{who} holds the ticker{on} {hold}; yours, “{text}”, shows {there}after it, {until}.",
        "fi": "{who} pitää tickeriä{on} {hold}; rivisi ”{text}” näkyy {there}sen jälkeen, {until}.",
    },
    "held_past": {
        "en": "{who} holds the ticker{on} {hold}, past the end of yours, “{text}”, so it does not"
        " show{there_end}.",
        "fi": "{who} pitää tickeriä{on} {hold}, yli rivisi ”{text}” lopun, joten se ei"
        " näy{there_end}.",
    },
    "elsewhere": {
        "en": "On the other screens it shows now, {until}.",
        "fi": "Muilla näytöillä se näkyy nyt, {until}.",
    },
    "status": {
        "en": "{who} holds the ticker{on} {hold}; the line shows {there}after it.",
        "fi": "{who} pitää tickeriä{on} {hold}; rivi näkyy {there}sen jälkeen.",
    },
    "status_past": {
        "en": "{who} holds the ticker{on} {hold}, past the end of the line, so it does not"
        " show{there_end}.",
        "fi": "{who} pitää tickeriä{on} {hold}, yli rivin lopun, joten se ei näy{there_end}.",
    },
    "on": {"en": " on {zones}", "fi": " alueilla {zones}"},
    "there": {"en": "there ", "fi": "siellä "},
    "there_end": {"en": " there", "fi": " siellä"},
    "until": {"en": "until {time}", "fi": "{time} asti"},
    "for_now": {"en": "for now", "fi": "toistaiseksi"},
    "emergency": {"en": "The emergency notice", "fi": "Hätäilmoitus"},
    "urgent": {"en": "An urgent announcement", "fi": "Kiireellinen tiedote"},
    "important": {"en": "An important announcement", "fi": "Tärkeä tiedote"},
    "announcement": {"en": "An announcement", "fi": "Tiedote"},
    "other": {"en": "A moment on the screens", "fi": "Näyttöjen hetki"},
}

ANNOUNCEMENTS = ("announcement", "ticker")
"""The templates of an announcement's card and of its ticker line."""


def _say(c: Context, key: str, **values: Any) -> str:
    return pick(SAY[key], c.caller.locale).format(**values)


def _end(until: Any) -> float:
    return datetime.fromisoformat(str(until)).timestamp() if until else float("inf")


class Hold:
    """The hold that ends last (the line shows everywhere once it ends) and where it holds."""

    def __init__(self, c: Context, ticker: dict[str, Any], holds: list[dict[str, Any]]) -> None:
        last = max(holds, key=lambda h: _end(h.get("until")))
        level, template = last.get("level"), last.get("template")
        kind = level if level in ("emergency", "urgent", "important") else None
        kind = kind or ("announcement" if template in ANNOUNCEMENTS else "other")
        self.ends = _end(last.get("until"))
        self.some = len(holds) < int(ticker.get("zone_count") or 0)
        names = ", ".join(str(h.get("zone_name") or h.get("zone_key")) for h in holds)
        until = last.get("until")
        self.values = {
            "who": _say(c, kind),
            "on": _say(c, "on", zones=names) if self.some else "",
            "hold": _say(c, "until", time=hhmm(until, c.time_zone))
            if until
            else _say(c, "for_now"),
            "there": _say(c, "there") if self.some else "",
            "there_end": _say(c, "there_end") if self.some else "",
        }


def _hold(c: Context, ticker: dict[str, Any]) -> Hold | None:
    holds = [h for h in ticker.get("held") or [] if isinstance(h, dict)]
    return Hold(c, ticker, holds) if holds else None


def set_reply(c: Context, ticker: dict[str, Any], text: str, until: str) -> str | None:
    """The reply to a line set while a claim holds the ticker; None when nothing does."""
    hold = _hold(c, ticker)
    if hold is None:
        return None
    ends = ticker.get("until")
    past = ends is not None and _end(ends) <= hold.ends
    reply = _say(c, "held_past" if past else "held", text=text, until=until, **hold.values)
    return f"{reply} {_say(c, 'elsewhere', until=until)}" if hold.some else reply


def status_line(c: Context, ticker: dict[str, Any]) -> str | None:
    hold = _hold(c, ticker)
    if hold is None:
        return None
    ends = ticker.get("until")
    past = ends is not None and _end(ends) <= hold.ends
    return _say(c, "status_past" if past else "status", **hold.values)
