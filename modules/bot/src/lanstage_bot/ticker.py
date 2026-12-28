"""`/ticker` (0018, D14 of the step 6 plan; mockup 09): the screens' manual ticker and its weekly
windows, through Screen's API with the person's rights. The replies quote the line, which is the
crew's own words but may hold anything: they go through the guard (no pings, no link off the
event's hosts) like every post that carries someone's words."""

from __future__ import annotations

from typing import Any

from . import days as week
from .clock import minute_of, next_at
from .components import Component
from .framework import Button, Command, Context, Field, Form, Option, Reply, Subcommand
from .guard import strip_foreign_links
from .texts import both
from .ticker_held import set_reply, status_line

TICKER = "/api/screen/ticker"
WINDOWS = "/api/screen/ticker/windows"
PERSONS = ("admin", "bot")
"""The ticker's sources that are a person's line (contracts/screen.md, `ticker`)."""


def say(c: Context, key: str, **values: Any) -> str:
    return c.say(f"ticker.{key}", **values)


def _quoted(c: Context, text: Any) -> str:
    return strip_foreign_links(str(text or ""), c.hosts)


def _set_by(c: Context, ticker: dict[str, Any]) -> str | None:
    """Who set the line (#878, mockup 09): Screen's `set_by_name`, the person's platform name then;
    a window's line is "Scheduled". A line saved before Screen kept the name names no one."""
    if ticker.get("source") == "window":
        return say(c, "scheduled")
    name = ticker.get("set_by_name")
    return say(c, "set_by", name=_quoted(c, name)) if name else None


def _set_reply(c: Context, ticker: dict[str, Any]) -> Reply:
    until = ticker.get("until")
    when = say(c, "until", time=c.hhmm(until)) if until else say(c, "for_now")
    text = _quoted(c, ticker.get("text"))
    reply = set_reply(c, ticker, text, when) or say(c, "set", text=text, until=when)
    who = _set_by(c, ticker)
    return Reply(
        f"{reply}\n{who}" if who else reply,
        buttons=[
            Button(say(c, "stop_now"), step="stop", style="danger"),
            Button(say(c, "keep"), step="keep", style="secondary"),
        ],
    )


async def _put(c: Context, text: str, until: str) -> Reply:
    at = None
    if until.strip():
        minute = minute_of(until)
        if minute is None:
            return Reply(say(c, "bad_time"))
        at = next_at(minute, c.now(), c.time_zone).isoformat()
    body = {"text": text, "until": at}
    ticker = await c.act("screen", "PUT", TICKER, body) or body
    return _set_reply(c, ticker)


def _window(c: Context, window: dict[str, Any]) -> str:
    def clock(minute: int) -> str:
        return f"{minute // 60:02d}{'.' if c.lang == 'fi' else ':'}{minute % 60:02d}"

    return say(
        c,
        "window",
        days=week.said(list(window.get("days") or []), c.lang),
        span=f"{clock(int(window.get('start_minute', 0)))}\N{EN DASH}"
        f"{clock(int(window.get('end_minute', 0)))}",
        text=_quoted(c, window.get("text")),
    )


async def _windows(c: Context) -> list[dict[str, Any]]:
    answer = await c.act("screen", "GET", WINDOWS, None) or {}
    return list(answer.get("windows") or [])


async def _status(c: Context) -> Reply:
    ticker = await c.act("screen", "GET", TICKER, None) or {}
    lines = [f"**{say(c, 'now')}**"]
    if ticker.get("text"):
        lines.append(f"“{_quoted(c, ticker['text'])}”")
        who = _set_by(c, ticker) or (
            say(c, "from_food") if ticker.get("source") == "pizza" else None
        )
        until = ticker.get("until")
        facts = [who] if who else []
        facts += [say(c, "until", time=c.hhmm(until))] if until else []
        if facts:
            lines.append(" · ".join(facts))
        held = status_line(c, ticker)
        if held:
            lines.append(held)
    else:
        lines.append(say(c, "empty"))
    windows = await _windows(c)
    if windows:
        lines.append(f"{say(c, 'windows')}: " + "; ".join(_window(c, w) for w in windows))
    return Reply("\n".join(lines))


async def _schedule_add(c: Context) -> Reply:
    days = week.parse(str(c.options.get("days") or ""))
    if days is None:
        return Reply(say(c, "bad_days"))
    start, end = minute_of(str(c.options.get("start"))), minute_of(str(c.options.get("end")))
    if start is None or end is None or start >= 1440:
        return Reply(say(c, "bad_time"))
    if end == start:  # an end before the start runs over midnight, as Screen's windows do
        return Reply(say(c, "same_time"))
    body = {"text": c.options["text"], "days": days, "start_minute": start, "end_minute": end}
    window = await c.act("screen", "POST", WINDOWS, body) or body
    repeats = week.repeats(days, c.lang)
    return Reply(say(c, "added", window=_window(c, window), repeats=repeats))


async def _schedule_list(c: Context) -> Reply:
    windows = await _windows(c)
    if not windows:
        return Reply(say(c, "no_windows"))
    return Reply("\n".join(f"{i}. {_window(c, w)}" for i, w in enumerate(windows, 1)))


async def _schedule_remove(c: Context) -> Reply:
    number = int(c.options.get("number") or 0)
    windows = await _windows(c)
    if not 1 <= number <= len(windows):
        return Reply(say(c, "no_number", n=number))
    window = windows[number - 1]
    await c.act("screen", "DELETE", f"{WINDOWS}/{window['id']}", None)
    return Reply(say(c, "removed", window=_window(c, window)))


async def run(c: Context) -> Reply:
    if c.subcommand == "set":
        return await _put(c, str(c.options["text"]), str(c.options.get("until") or ""))
    if c.subcommand == "stop":
        await c.act("screen", "DELETE", TICKER, None)
        return Reply(say(c, "stopped"))
    if c.subcommand == "schedule add":
        return await _schedule_add(c)
    if c.subcommand == "schedule list":
        return await _schedule_list(c)
    if c.subcommand == "schedule remove":
        return await _schedule_remove(c)
    return await _status(c)


async def on_component(c: Context, component: Component, values: dict[str, str]) -> Reply:
    if component.step == "stop":
        await c.act("screen", "DELETE", TICKER, None)
        return Reply(say(c, "stopped"))
    # "Keep until …": the person's line as it is now, with a new end. A window's or the food
    # line shows once theirs ran out; putting it would make it manual and hide every window.
    ticker = await c.act("screen", "GET", TICKER, None) or {}
    if not ticker.get("text"):
        return Reply(say(c, "empty"))
    if ticker.get("source") not in PERSONS:
        return Reply(say(c, "ran_out"))
    return await _put(c, str(ticker["text"]), values.get("until", ""))


def keep_form(c: Context, component: Component | None) -> Form:
    field = Field("until", say(c, "keep_field"), max_length=5)
    return Form("kept", say(c, "keep_form"), (field,))


TEXT = Option("text", both("command.ticker.set.text"), required=True)
TICKER_COMMAND = Command(
    name="ticker",
    flag=None,
    description=both("command.ticker"),
    run=run,
    subcommands=(
        Subcommand(
            "set",
            both("command.ticker.set"),
            (TEXT, Option("until", both("command.ticker.set.until"))),
        ),
        Subcommand("stop", both("command.ticker.stop")),
        Subcommand("status", both("command.ticker.status")),
        Subcommand(
            "add",
            both("command.ticker.schedule.add"),
            (
                Option("days", both("command.ticker.schedule.add.days"), required=True),
                Option("start", both("command.ticker.schedule.add.start"), required=True),
                Option("end", both("command.ticker.schedule.add.end"), required=True),
                TEXT,
            ),
            group="schedule",
        ),
        Subcommand("list", both("command.ticker.schedule.list"), group="schedule"),
        Subcommand(
            "remove",
            both("command.ticker.schedule.remove"),
            (Option("number", both("command.ticker.schedule.remove.number"), "integer", True),),
            group="schedule",
        ),
    ),
    groups={"schedule": both("command.ticker.schedule")},
    on_component=on_component,
    forms={"keep": keep_form},
    right_names={"screen.ticker.write": both("right.screen.ticker.write")},
)
