"""What the hub's Play tab says (L1, D10, #948): the urgent "where to go" pinned on top, my matches
with my team, my room and who I play, and my next sessions, each opening the tournament's My
sessions. One card under the poster on a phone (sheet 21); from 1100 px the card takes the page's
width under a slim poster, my matches beside my sessions (sheet 26, 0032). HTML only; play_page
picks the state."""

from __future__ import annotations

from datetime import datetime
from typing import Any

from lanstage_kit import ui

from .checkin_views import discord_form
from .language import clock, say
from .match_names import match_name

MY_SESSIONS = "/tournament/"
SECONDARY = "lanstage-button lanstage-button--secondary lanstage-button--lg lanstage-button--block"
STATES = ("waiting", "called", "playing", "scoring", "done")


def _head(text: str) -> str:
    return (
        f'<span class="lanstage-task__icon">{ui.icon("flag")}</span>'
        f"<h1>{ui.esc(say('play.title'))}</h1>"
        f'<p class="lanstage-muted">{ui.esc(text)}</p>'
    )


def _sessions_link(key: str = "play.open_sessions") -> str:
    label = ui.esc(say(key))
    return f'<a class="{SECONDARY}" href="{MY_SESSIONS}">{ui.icon("calendar")}{label}</a>'


def signed_out() -> str:
    return (
        _head(say("play.sign_in"))
        + discord_form("/notify/play", say("checkin.discord"))
        + _sessions_link("play.see_sessions")
    )


def not_a_member() -> str:
    return (
        _head(say("play.join_first"))
        + '<a class="lanstage-button lanstage-button--primary lanstage-button--lg '
        'lanstage-button--block"'
        f' href="/notify/join">{ui.esc(say("schedule.join"))}</a>'
        + _sessions_link("play.see_sessions")
    )


def off() -> str:
    return _head(say("play.off"))


def down() -> str:
    return (
        _head(say("play.lead"))
        + ui.notice("down", say("play.down"), say("door.failed_text"))
        + _sessions_link()
    )


def _names(items: list[dict[str, Any]]) -> str:
    return ", ".join(str(i.get("name", "")) for i in items)


def where_to_go(go: dict[str, Any] | None) -> str:
    """Pinned on top, as an urgent announcement is on the front door (#780)."""
    if not go:
        return ""
    room = go.get("room")
    # A match with no room asked for (a solo heat at the venue) is on now, not somewhere to go.
    over, head = (
        (say("play.where_to_go"), say("play.go_to", room=room))
        if room
        else (say("play.on_now"), say("play.match_on"))
    )
    match = match_name(go, go.get("match_label"))
    parts = [p for p in (go.get("team"), match, go.get("session_name")) if p]
    line = " · ".join(str(p) for p in parts)
    lead = say("play.you_play_for", line=line) if go.get("team") else line
    return (
        '<section class="lanstage-play__urgent" role="alert">'
        f'<p class="lanstage-overline">{ui.icon("alert")}{ui.esc(over)}</p>'
        f"<h2>{ui.esc(head)}</h2><p>{ui.esc(lead)}</p></section>"
    )


def _fact(ico: str, text: str) -> str:
    return f"<li>{ui.icon(ico)}<span>{ui.esc(text)}</span></li>"


def _how_to_play(session: dict[str, Any]) -> str:
    """The session's instructions page (D23 A), in a new tab with no hold on the hub. The tournament
    keeps only https links; checked again here, since an href is where a bad scheme would run."""
    url = session.get("instructions_url")
    if not isinstance(url, str) or not url.startswith("https://"):
        return ""
    return (
        f'<li>{ui.icon("info")}<a href="{ui.esc(url)}" target="_blank"'
        f' rel="noopener noreferrer">{ui.esc(say("play.how_to_play"))}</a></li>'
    )


def _match(m: dict[str, Any]) -> str:
    match, team, room = m.get("match") or {}, m.get("team"), m.get("room")
    rows = []
    if team:
        mates, name = team.get("mates") or [], str(team.get("name"))
        named = say("play.team_with", team=name, mates=_names(mates)) if mates else name
        rows.append(_fact("users", named))
    if room:
        rows.append(_fact("pin", say("play.room", room=room.get("name"))))
    if m.get("opponents"):
        rows.append(_fact("flag", say("play.against", names=_names(m["opponents"]))))
    rows.append(_how_to_play(m.get("session") or {}))
    known = str(match.get("state"))
    state = say(f"play.state.{known}") if known in STATES else ""
    if known == "waiting" and not team:
        # Only the lobby is open: no teams yet, whatever "waiting" says (#1253).
        state = say("play.state.lobby" if room else "play.state.no_lobby")
    urgent = " lanstage-play__match--urgent" if m.get("urgent") else ""
    return (
        f'<article class="lanstage-play__match{urgent}">'
        f'<p class="lanstage-overline">{ui.esc((m.get("session") or {}).get("name"))}</p>'
        f"<h3>{ui.esc(match_name(match, match.get('label')))}"
        f'<span class="lanstage-badge">{ui.esc(state)}</span></h3>'
        f'<ul class="lanstage-play__facts">{"".join(rows)}</ul></article>'
    )


def matches(items: list[dict[str, Any]]) -> str:
    body = (
        "".join(_match(m) for m in items)
        if items
        else f'<p class="lanstage-muted">{ui.esc(say("play.no_matches"))}</p>'
    )
    title = ui.esc(say("play.my_matches"))
    return (
        f'<section class="lanstage-play__section" aria-label="{title}">'
        f"<h2>{title}</h2>{body}</section>"
    )


def _when(iso: str, zone: str) -> str:
    try:
        return clock(datetime.fromisoformat(iso.replace("Z", "+00:00")), zone)
    except (TypeError, ValueError):
        return ""


def sessions(days: list[dict[str, Any]], summary: dict[str, Any], zone: str) -> str:
    """My sessions still ahead first, then those with sign-up open; each opens My sessions."""
    mine: list[str] = []
    open_: list[str] = []
    for day in days:
        for item in day.get("sessions") or []:
            s = item.get("session") or {}
            if s.get("status") in ("finished", "cancelled"):
                continue
            soon = (
                f'<small class="lanstage-play__soon">{ui.esc(say("play.closes_soon"))}</small>'
                if item.get("closing_soon")
                else ""
            )
            row = (
                f'<a class="lanstage-front-door__link" href="{MY_SESSIONS}">{ui.icon("clock")}'
                f"<span><b>{ui.esc(s.get('name'))}</b>"
                f"<small>{ui.esc(_when(str(s.get('starts_at')), zone))}</small>{soon}</span>"
                f"{ui.icon('right')}</a>"
            )
            if item.get("registered"):
                mine.append(row)
            elif s.get("status") == "registration_open":
                open_.append(row)
    none = f'<p class="lanstage-muted">{ui.esc(say("play.no_session"))}</p>'
    lead = "".join(mine) if mine else none
    more = (
        f'<p class="lanstage-overline">{ui.esc(say("play.open_count", n=len(open_)))}</p>'
        + "".join(open_)
        if open_
        else ""
    )
    count = int(summary.get("open_count") or 0)
    tail = _sessions_link("play.find_session" if not mine and count else "play.open_sessions")
    title = ui.esc(say("play.my_sessions"))
    return (
        f'<section class="lanstage-play__section" aria-label="{title}">'
        f"<h2>{title}</h2>{lead}{more}{tail}</section>"
    )


def page(read: dict[str, Any], zone: str) -> str:
    summary = read.get("summary") or {}
    # The sections in a box of their own: side by side from 1100 px (sheet 26), stacked below it.
    return (
        '<div class="lanstage-play">'
        + where_to_go(summary.get("where_to_go"))
        + '<div class="lanstage-play__head">'
        + _head(say("play.lead"))
        + "</div>"
        + '<div class="lanstage-play__cols">'
        + matches(read.get("matches") or [])
        + sessions(read.get("days") or [], summary, zone)
        + "</div></div>"
    )
