"""The states of the event's base address `/` (#750, #1557): what a visitor the event is closed
to is told under the poster, the crew's way in there, the Draft notice, the archived event's
"ended" and the urgent banner pinned over Now. HTML only; front_door picks the state, now_views
draws Now's boxes."""

from __future__ import annotations

from typing import Any

from lanstage_kit import ui

SECONDARY = "lanstage-button lanstage-button--secondary lanstage-button--lg lanstage-button--block"
PRIMARY = "lanstage-button lanstage-button--primary lanstage-button--lg lanstage-button--block"


def _state(ico: str, title: str, text: str) -> str:
    return (
        f'<span class="lanstage-task__icon">{ui.icon(ico)}</span><h1>{ui.esc(title)}</h1>'
        f'<p class="lanstage-muted">{ui.esc(text)}</p>'
    )


def ended() -> str:
    text = "Thanks for coming. Its pages stay open to read. Its alerts have stopped."
    return _state("archive", "The event has ended", text)


def not_open() -> str:
    return _state(
        "clock",
        "Not open yet",
        "The organisers are still preparing this event. Its page opens when they publish it.",
    )


def draft_notice() -> str:
    return ui.notice("info", "Draft", "Only the organisers see this event until it opens.")


def closed(mode: str) -> str:
    """The info-page mode keeps this guest out (contracts/tenants.md, Info-page mode)."""
    if mode == "venue_only":
        return _state(
            "pin",
            "Open at the venue",
            "This event's page opens on the venue's Wi-Fi. Join it there, then open this page"
            " again. Alerts you turned on here still arrive.",
        )
    return _state(
        "lock",
        "For members",
        "This event's page is open to its members only. Alerts you turned on here are paused"
        " until it opens again.",
    )


def no_event() -> str:
    return _state(
        "compass", "No event here", "There's no event at this address. Check the link you got."
    )


def failed() -> str:
    again = f'<a class="{PRIMARY}" href="/">{ui.icon("refresh")}Try again</a>'
    return _state("alert", "Couldn't load the event", "Try again in a moment.") + again


def urgent(items: list[dict[str, Any]]) -> str:
    """An urgent announcement's banner, full width above everything, until the crew lifts it."""
    rows = [
        '<section class="lanstage-front-door__urgent" role="alert">'
        f'<p class="lanstage-overline">{ui.icon("alert")}Urgent</p>'
        f"<h2>{ui.esc(a.get('title'))}</h2>"
        + (f"<p>{ui.esc(a.get('body'))}</p>" if a.get("body") else "")
        + "<p><small>Stays here until the crew lifts it</small></p></section>"
        for a in items
        if a.get("level") == "urgent"
    ]
    return "".join(rows)


def crew(signed_in: bool) -> str:
    """The organisers' way in: admin sends a signed-out browser on to its sign-in."""
    label = "Open admin" if signed_in else "Sign in"
    return (
        '<div class="lanstage-front-door__crew"><p class="lanstage-overline">Crew &amp; organisers'
        "</p>"
        f'<a class="{SECONDARY}" href="/admin/">{ui.icon("lock")}{label}</a></div>'
    )
