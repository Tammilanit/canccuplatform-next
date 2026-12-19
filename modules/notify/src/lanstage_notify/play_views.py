"""What the hub's Play tab says (L1, D10, #948): the urgent "where to go" pinned on top, my matches
with my team, my room and who I play, and my next sessions, each opening the tournament's My
sessions. One card under the poster on a phone (sheet 21); from 1100 px the card takes the page's
width under a slim poster, my matches beside my sessions (sheet 26, 0032). HTML only; play_page
picks the state."""

from __future__ import annotations

from typing import Any

from lanstage_kit import ui

from .checkin_views import discord_form

MY_SESSIONS = "/tournament/"
SECONDARY = "lanstage-button lanstage-button--secondary lanstage-button--lg lanstage-button--block"
STATES = {
    "waiting": "Teams made",
    "called": "Called",
    "playing": "Playing",
    "scoring": "Scoring",
    "done": "Played",
}


def _head(text: str) -> str:
    return (
        f'<span class="lanstage-task__icon">{ui.icon("flag")}</span><h1>Play</h1>'
        f'<p class="lanstage-muted">{ui.esc(text)}</p>'
    )


def _sessions_link(label: str = "Open My sessions") -> str:
    return f'<a class="{SECONDARY}" href="{MY_SESSIONS}">{ui.icon("calendar")}{label}</a>'


def signed_out() -> str:
    return (
        _head("Sign in with Discord to see your matches, your team and where to go.")
        + discord_form("/notify/play", "Continue with Discord")
        + _sessions_link("See the sessions")
    )


def not_a_member() -> str:
    return (
        _head("Join the event first: playing is for its members.")
        + '<a class="lanstage-button lanstage-button--primary lanstage-button--lg '
        'lanstage-button--block"'
        ' href="/notify/join">Join the event</a>' + _sessions_link("See the sessions")
    )


def off() -> str:
    return _head("The tournament is not on at this event.")


def down() -> str:
    return (
        _head("Your matches, your team and where to go.")
        + ui.notice("down", "Couldn't load your matches", "Try again in a moment.")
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
        ("Where to go now", f"Go to {room} now") if room else ("On now", "Your match is on now")
    )
    parts = [p for p in (go.get("team"), go.get("match_label"), go.get("session_name")) if p]
    line = " · ".join(str(p) for p in parts)
    lead = f"You play for {line}" if go.get("team") else line
    return (
        '<section class="lanstage-play__urgent" role="alert">'
        f'<p class="lanstage-overline">{ui.icon("alert")}{over}</p>'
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
        ' rel="noopener noreferrer">How to play</a></li>'
    )


def _match(m: dict[str, Any]) -> str:
    match, team, room = m.get("match") or {}, m.get("team"), m.get("room")
    rows = []
    if team:
        mates = team.get("mates") or []
        with_ = f" · With {_names(mates)}" if mates else ""
        rows.append(_fact("users", f"{team.get('name')}{with_}"))
    if room:
        rows.append(_fact("pin", f"Room: {room.get('name')}"))
    if m.get("opponents"):
        rows.append(_fact("flag", f"Against {_names(m['opponents'])}"))
    rows.append(_how_to_play(m.get("session") or {}))
    state = STATES.get(str(match.get("state")), "")
    if match.get("state") == "waiting" and not team:
        # Only the lobby is open: no teams yet, whatever "waiting" says (#1253).
        state = "Lobby open" if room else "Waiting"
    urgent = " lanstage-play__match--urgent" if m.get("urgent") else ""
    return (
        f'<article class="lanstage-play__match{urgent}">'
        f'<p class="lanstage-overline">{ui.esc((m.get("session") or {}).get("name"))}</p>'
        f"<h3>{ui.esc(match.get('label'))}"
        f'<span class="lanstage-badge">{ui.esc(state)}</span></h3>'
        f'<ul class="lanstage-play__facts">{"".join(rows)}</ul></article>'
    )


def matches(items: list[dict[str, Any]]) -> str:
    body = (
        "".join(_match(m) for m in items)
        if items
        else '<p class="lanstage-muted">No matches yet: your team and room show here once the'
        " game master makes the teams.</p>"
    )
    return (
        '<section class="lanstage-play__section" aria-label="My matches">'
        f"<h2>My matches</h2>{body}</section>"
    )


def _when(iso: str, zone: str) -> str:
    try:
        return ui.local_time(iso, zone).strftime("%H:%M")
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
                '<small class="lanstage-play__soon">Sign-up closes soon</small>'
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
    lead = "".join(mine) if mine else '<p class="lanstage-muted">You are in no session yet.</p>'
    more = (
        f'<p class="lanstage-overline">Sign-up open · {len(open_)}</p>' + "".join(open_)
        if open_
        else ""
    )
    count = int(summary.get("open_count") or 0)
    tail = _sessions_link("Find a session" if not mine and count else "Open My sessions")
    return (
        '<section class="lanstage-play__section" aria-label="My next sessions">'
        f"<h2>My next sessions</h2>{lead}{more}{tail}</section>"
    )


def page(read: dict[str, Any], zone: str) -> str:
    summary = read.get("summary") or {}
    # The sections in a box of their own: side by side from 1100 px (sheet 26), stacked below it.
    return (
        '<div class="lanstage-play">'
        + where_to_go(summary.get("where_to_go"))
        + '<div class="lanstage-play__head">'
        + _head("Your matches, your team and where to go.")
        + "</div>"
        + '<div class="lanstage-play__cols">'
        + matches(read.get("matches") or [])
        + sessions(read.get("days") or [], summary, zone)
        + "</div></div>"
    )
