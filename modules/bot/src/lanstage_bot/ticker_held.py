"""What stands in the ticker's place (#899; contracts/screen.md, Ticker, `held`): `/ticker` says the
person's line shows after an announcement that holds the ticker, and on which zones when it is not
all of them, never "on every screen" while it is not shown."""

from __future__ import annotations

from datetime import datetime
from typing import Any

from .framework import Context

ANNOUNCEMENTS = ("announcement", "ticker")
"""The templates of an announcement's card and of its ticker line."""


def _say(c: Context, key: str, **values: Any) -> str:
    return c.say(f"held.{key}", **values)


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
            "hold": _say(c, "until", time=c.hhmm(until)) if until else _say(c, "for_now"),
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
