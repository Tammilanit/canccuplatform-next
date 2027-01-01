"""`/finals` (#1722): the legacy bot's command at 12f2b03 (`bot/cogs/finals.py`) on the framework,
exactly as the product owner asked (2026-11-28, #161). One private answer: the season's status
line and a link button that signs the person in to the mini tourney (never a URL in the text);
while an individual season is open, Register with the cleaned server nickname or a red Withdraw
behind Yes / No. Each call reads the app at that moment and keeps nothing: a team can be swapped.

Register answers within Discord's 3 seconds as a form step (framework.FormOpener), because the
app's refusal of the name is what opens the name form; the other steps are deferred as usual.
The link runs out after about 15 minutes; the framework then says to run the command again.

Beside the legacy command: once a season has started, a drawn player reads their team and one
left out reads that they did not fit; a full sign-up still takes reserves, up to the app's 36.

On only where the Finals tab's switch is on (commands.wanted): one bot at a time answers it."""

from __future__ import annotations

import asyncio
from datetime import datetime
from typing import Any

from .components import Component
from .finals_provider import NICK_MAX, FinalsProvider, public_url_or_empty, sanitize_nick
from .finals_provider import strip_foreign_urls as stripped
from .framework import Button, Command, Context, Field, Form, Refused, Reply, Unreachable
from .texts import both, text

FLAG = "finals.enabled"
MOST = 36
"""The app's most players in a season, reserves included: its largest format, 12 teams of 3."""
OPEN_DEADLINE_S = 2.5
"""Register's calls before it answers, within Discord's 3 seconds."""
REGISTER, WITHDRAW, NAMED, YES, NO = "register", "withdraw", "named", "yes", "no"


def say(c: Context, key: str, **values: Any) -> str:
    return c.say(f"finals.{key}", **values)


def _int(value: Any) -> int:
    return value if isinstance(value, int) and not isinstance(value, bool) else 0


def _open(season: dict[str, Any] | None) -> bool:
    """Sign-up by Discord: an individual season in `register`."""
    if not season:
        return False
    return season.get("state") == "register" and season.get("mode") != "teams"


def _count(c: Context, season: dict[str, Any]) -> str:
    registered, capacity = _int(season.get("registered")), _int(season.get("capacity"))
    unit = "teams" if season.get("mode") == "teams" else "players"
    words = say(c, unit, registered=registered, capacity=capacity)
    if _open(season) and registered >= capacity:
        words += " · " + say(c, "full" if registered >= MOST else "full_reserves")
    return words


def status_line(
    c: Context, p: FinalsProvider, season: dict[str, Any] | None, entry: dict[str, Any] | None
) -> str:
    if not season:
        return say(c, "no_season")
    state = str(season.get("state") or "")
    name = stripped(str(season.get("name") or "Finals"), p.public)
    if state == "finished":
        champion = (season.get("champion") or {}).get("name")
        if champion:
            return say(c, "line_champion", name=name, champion=stripped(str(champion), p.public))
        return say(c, "line_finished", name=name)
    known = state in ("register", "active")
    shown = say(c, f"state.{state}") if known else stripped(state, p.public).strip()
    line = say(c, "line", name=name, state=shown, count=_count(c, season))
    if entry is not None and state == "register":
        line += " · " + say(c, "signed_up_as", name=stripped(str(entry.get("name")), p.public))
    elif state == "register" and season.get("mode") == "teams":
        line += " · " + say(c, "team_signup")
    return line


def _names(c: Context, p: FinalsProvider, names: list[str]) -> str:
    bold = [f"**{stripped(n, p.public)}**" for n in names]
    if len(bold) < 2:
        return "".join(bold)
    return f"{', '.join(bold[:-1])} {say(c, 'and')} {bold[-1]}"


async def team_words(
    c: Context, p: FinalsProvider, season: dict[str, Any], entry: dict[str, Any]
) -> str:
    """Once started: the person's team as the app has it now, or that they did not fit."""
    team_id = entry.get("team_id")
    if team_id is None:
        return say(c, "left_out")
    read = await p.season(str(season["id"]))
    for team in read.get("teams") or []:
        if isinstance(team, dict) and str(team.get("id")) == str(team_id):
            team_name = stripped(str(team.get("name") or ""), p.public)
            others = [str(n) for n in team.get("players") or [] if n != entry.get("name")]
            if not others:
                return say(c, "in_team_alone", team=team_name)
            return say(c, "in_team", team=team_name, others=_names(c, p, others))
    return ""


async def _team(c: Context, p: FinalsProvider, season: dict[str, Any], user: str) -> str:
    """The team sentence of a running season, or nothing when its reads fail: the status line
    and the link still answer."""
    try:
        started = await _entry(p, season, user)
        return "" if started is None else await team_words(c, p, season, started)
    except Refused, Unreachable:
        return ""


async def _entry(p: FinalsProvider, season: dict[str, Any], user: str) -> dict[str, Any] | None:
    try:
        return await p.entry(str(season["id"]), user)
    except Refused as refused:
        if refused.code != "not_registered":
            raise
        return None


def error_text(c: Context, code: str | None) -> str:
    """The app's refusal in the legacy bot's words; anything else is "try again later"."""
    words = {
        "registration_closed": "closed",
        "no_season": "no_season",
        "not_registered": "not_registered",
    }
    return say(c, words[code]) if code in words else say(c, "unavailable")


async def _provider(c: Context) -> FinalsProvider | None:
    return None if c.finals is None else await c.finals()


def _off(c: Context) -> Reply:
    return Reply(text("answer.feature_off", c.lang, command="/finals", event=c.event_name))


async def run(c: Context) -> Reply:
    p = await _provider(c)
    if p is None:  # switched off meanwhile, or the connection went
        return _off(c)
    caller = c.caller
    try:
        season = await p.status()
        link = await p.link(caller.user_id, caller.nickname, caller.role_ids)
        entry, extra = None, ""
        if season and _open(season):
            entry = await _entry(p, season, caller.user_id)
        elif season and season.get("state") == "active":
            extra = await _team(c, p, season, caller.user_id)
    except Refused as refused:
        return Reply(error_text(c, refused.code))
    except Unreachable:
        return Reply(error_text(c, None))
    content = status_line(c, p, season, entry)
    if extra:
        content += f" · {extra}"
    buttons: list[Button] = []
    if season and _open(season):
        sid = str(season["id"])
        if entry is not None:
            buttons.append(Button(say(c, "withdraw"), step=WITHDRAW, args=sid, style="danger"))
        elif _int(season.get("registered")) < MOST:
            buttons.append(Button(say(c, "register"), step=REGISTER, args=sid, style="success"))
    url = public_url_or_empty(str(link.get("url") or ""), p.public)
    expires = None
    if url:
        buttons.append(Button(say(c, "link"), url=url, style="link"))
        expires = _expiry(link.get("expires_at"))
    return Reply(content, buttons=buttons, expires_at=expires)


def _expiry(value: Any) -> datetime | None:
    try:
        return datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except ValueError:
        return None


def name_form(c: Context, season_id: str, reason: str) -> Form:
    field = Field("name", say(c, "name_label"), max_length=NICK_MAX, placeholder=reason)
    return Form(NAMED, say(c, "form_title"), (field,), args=season_id)


async def _signed_up(c: Context, p: FinalsProvider, result: dict[str, Any], name: str) -> str:
    if result.get("created") is False:
        return say(c, "already")
    try:
        season = await p.status()
    except Refused, Unreachable:
        season = None  # the sign-up stands; only the reserve's words are left out
    if season and _int(season.get("registered")) > _int(season.get("capacity")):
        return say(c, "reserve", name=name)
    return say(c, "signed_up", name=name)


async def _closed_or_full(c: Context, p: FinalsProvider, deadline: float | None = None) -> str:
    """The status read behind "full"; past `deadline` (the loop's clock) it is plain "closed"."""
    try:
        async with asyncio.timeout_at(deadline):
            season = await p.status()
    except Refused, Unreachable, TimeoutError:
        season = None
    full = season and _open(season) and _int(season.get("registered")) >= MOST
    return say(c, "full_now", most=MOST) if full else say(c, "closed")


async def open_register(c: Context, component: Component | None) -> Form | Reply:
    """Register: the name form when the nickname cannot be used or the app refuses it, else the
    outcome at once, as a new private message."""
    season_id = component.args if component is not None else ""
    name = sanitize_nick(c.caller.nickname) or sanitize_nick(c.caller.username)
    if not name:
        return name_form(c, season_id, say(c, "nick_unusable"))
    p = await _provider(c)
    if p is None:
        return _off(c)
    deadline = asyncio.get_running_loop().time() + OPEN_DEADLINE_S
    try:
        async with asyncio.timeout_at(deadline):
            result = await p.register(season_id, c.caller.user_id, name)
            return Reply(await _signed_up(c, p, result, name))
    except TimeoutError:
        return Reply(error_text(c, None))
    except Refused as refused:
        if refused.code == "name_taken":
            return name_form(c, season_id, say(c, "taken_reason", name=name))
        if refused.code == "invalid_request":
            return name_form(c, season_id, say(c, "pick_name"))
        if refused.code == "registration_closed":
            return Reply(await _closed_or_full(c, p, deadline))
        return Reply(error_text(c, refused.code))
    except Unreachable:
        return Reply(error_text(c, None))


async def submit_name(c: Context, p: FinalsProvider, season_id: str, raw: str) -> Reply:
    name = sanitize_nick(raw)
    if not name:
        return Reply(say(c, "unusable", most=NICK_MAX))
    try:
        result = await p.register(season_id, c.caller.user_id, name)
    except Refused as refused:
        if refused.code == "name_taken":
            return Reply(say(c, "taken", name=name))
        if refused.code == "invalid_request":
            return Reply(say(c, "unusable", most=NICK_MAX))
        if refused.code == "registration_closed":
            return Reply(await _closed_or_full(c, p))
        return Reply(error_text(c, refused.code))
    return Reply(await _signed_up(c, p, result, name))


async def ask_withdraw(c: Context, p: FinalsProvider, season_id: str) -> Reply:
    """Yes / No before the withdraw; the season's name read again, for the question."""
    season = await p.status()
    name = say(c, "this_season")
    if season and str(season.get("id")) == season_id:
        name = stripped(str(season.get("name") or ""), p.public) or name
    return Reply(
        say(c, "ask_withdraw", name=name),
        buttons=[
            Button(say(c, "yes"), step=YES, args=season_id, style="danger"),
            Button(say(c, "no"), step=NO, style="secondary"),
        ],
    )


async def withdraw(c: Context, p: FinalsProvider, season_id: str) -> Reply:
    try:
        await p.cancel(season_id, c.caller.user_id)
    except Refused as refused:
        if refused.code == "registration_closed":
            return Reply(say(c, "started"))
        return Reply(error_text(c, refused.code))
    return Reply(say(c, "withdrawn"))


async def on_component(c: Context, component: Component, values: dict[str, str]) -> Reply:
    if component.step == NO:
        return Reply(say(c, "unchanged"))
    p = await _provider(c)
    if p is None:
        return _off(c)
    try:
        if component.step == NAMED:
            return await submit_name(c, p, component.args, values.get("name", ""))
        if component.step == WITHDRAW:
            return await ask_withdraw(c, p, component.args)
        return await withdraw(c, p, component.args)
    except Refused as refused:
        return Reply(error_text(c, refused.code))
    except Unreachable:
        return Reply(error_text(c, None))


FINALS = Command(
    name="finals",
    flag=FLAG,
    description=both("command.finals"),
    run=run,
    on_component=on_component,
    forms={REGISTER: open_register},
)
