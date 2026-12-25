"""The states of the event's base address `/` (#750, #1557): what a visitor the event is closed
to is told under the poster, the crew's way in there, the Draft notice, the archived event's
"ended" and the urgent banner pinned over Now. HTML only; front_door picks the state, now_views
draws Now's boxes."""

from __future__ import annotations

from typing import Any

from lanstage_kit import ui

from .language import say

SECONDARY = "lanstage-button lanstage-button--secondary lanstage-button--lg lanstage-button--block"
PRIMARY = "lanstage-button lanstage-button--primary lanstage-button--lg lanstage-button--block"


def _state(ico: str, title: str, text: str) -> str:
    return (
        f'<span class="lanstage-task__icon">{ui.icon(ico)}</span><h1>{ui.esc(title)}</h1>'
        f'<p class="lanstage-muted">{ui.esc(text)}</p>'
    )


def ended() -> str:
    return _state("archive", say("door.ended"), say("door.ended_text"))


def not_open() -> str:
    return _state(
        "clock",
        say("door.not_open"),
        say("door.not_open_text"),
    )


def draft_notice() -> str:
    return ui.notice("info", say("door.draft"), say("door.draft_text"))


def closed(mode: str) -> str:
    """The info-page mode keeps this guest out (contracts/tenants.md, Info-page mode)."""
    if mode == "venue_only":
        return _state("pin", say("door.venue_only"), say("door.venue_only_text"))
    return _state("lock", say("door.members"), say("door.members_text"))


def no_event() -> str:
    return _state("compass", say("door.no_event"), say("door.no_event_text"))


def failed() -> str:
    again = f'<a class="{PRIMARY}" href="/">{ui.icon("refresh")}{ui.esc(say("door.again"))}</a>'
    return _state("alert", say("door.failed"), say("door.failed_text")) + again


def urgent(items: list[dict[str, Any]]) -> str:
    """An urgent announcement's banner, full width above everything, until the crew lifts it."""
    rows = [
        '<section class="lanstage-front-door__urgent" role="alert">'
        f'<p class="lanstage-overline">{ui.icon("alert")}{ui.esc(say("door.urgent"))}</p>'
        f"<h2>{ui.esc(a.get('title'))}</h2>"
        + (f"<p>{ui.esc(a.get('body'))}</p>" if a.get("body") else "")
        + f"<p><small>{ui.esc(say('door.urgent_stays'))}</small></p></section>"
        for a in items
        if a.get("level") == "urgent"
    ]
    return "".join(rows)


def crew(signed_in: bool) -> str:
    """The organisers' way in: admin sends a signed-out browser on to its sign-in."""
    label = ui.esc(say("door.open_admin" if signed_in else "door.sign_in"))
    return (
        '<div class="lanstage-front-door__crew"><p class="lanstage-overline">'
        f"{ui.esc(say('door.crew'))}</p>"
        f'<a class="{SECONDARY}" href="/admin/">{ui.icon("lock")}{label}</a></div>'
    )
